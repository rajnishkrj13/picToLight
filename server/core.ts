import "dotenv/config";
import { plan, secondFactor, entitlement } from "./access";
import { PrismaClient, Prisma, User } from "@prisma/client";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  ConflictException,
} from "@nestjs/common";
import { z } from "zod";
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export const uid = z.string().uuid();
export const title = z.string().trim().min(1).max(120);
export const code = title
  .regex(/^[A-Za-z0-9._-]+$/)
  .max(48)
  .toUpperCase();
export const note = z.string().trim().max(500).default("");
export const qty = z.number().int().positive().max(100000000);
export const count = qty.or(z.literal(0));
export const date = z.iso.date().or(z.literal("")).default("");
export const today = () => new Date().toISOString().slice(0, 10);
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const json = (x: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(x));
export function check(value: unknown, message: string): asserts value {
  if (!value) throw new BadRequestException(message);
}
export function conflict(value: unknown, message: string): asserts value {
  if (!value) throw new ConflictException(message);
}
export function found<T>(value: T | null | undefined): T {
  if (!value) throw new NotFoundException("Record unavailable");
  return value;
}
export function allow(value: unknown): asserts value {
  if (!value) throw new ForbiddenException("Access denied");
}
export const roles = [
  "Admin",
  "Manager",
  "Storekeeper",
  "Inventory",
  "Purchase",
  "Dispatch",
  "Employee",
  "Auditor",
  "Integration",
] as const;
export const visibleUser = {
  id: true,
  name: true,
  login: true,
  department: true,
  costCentre: true,
  role: true,
  active: true,
} as const;
export type Actor = Pick<
  User,
  "id" | "name" | "role" | "tenantId" | "login" | "department"
>;
export type Context = {
  t: Tx;
  tenantId: string;
  user: Actor;
  sessionId: string;
  sites: string[];
  postings?: string[];
  key: string;
  warehouseId?: string;
  documentId?: string;
};
export const authorized = (c: Context, ...roles: string[]) =>
  ["Admin", ...roles].includes(c.user.role);
export const permit = (c: Context, ...roles: string[]) =>
  allow(authorized(c, ...roles));
export const site = (c: Context, id: string) => {
  allow(c.sites.includes(id));
  c.warehouseId ??= id;
  return id;
};
export async function lock(t: Tx, tenantId: string) {
  await t.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId}::uuid FOR UPDATE`;
}
export async function passwordHash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const derived = (await promisify(scrypt)(password, salt, 64)) as Buffer;
  return salt + "." + derived.toString("hex");
}
export const loginBody = z.strictObject({
  tenant: code,
  login: title.toLowerCase(),
  password: z.string().min(1).max(200),
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export async function authenticate(body: unknown) {
  const { tenant, login, password, otp } = loginBody.parse(body);
  const user = await db.user.findFirst({
    where: { tenant: { code: tenant }, login, active: true },
  });
  const actual = await passwordHash(password, user?.hash.split(".")[0]);
  if (!user || !timingSafeEqual(Buffer.from(user.hash), Buffer.from(actual)))
    throw new UnauthorizedException("Invalid workspace or credentials");
  const workspace = await db.tenant.findUniqueOrThrow({
    where: { id: user.tenantId },
  });
  plan(workspace.code, workspace.plan);
  const otpKey = secondFactor(tenant, login, otp);
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 8 * 3600000);
  const { tenantId, id: userId } = user;
  await db.$transaction(async (t) => {
    await t.session.create({
      data: { tenantId, userId, token: sha(token), expires },
    });
    await t.audit.create({
      data: {
        tenantId,
        actorId: userId,
        key: otpKey || crypto.randomUUID(),
        action: "Login",
        digest: "",
        result: {},
      },
    });
  });
  return { token, expires };
}
export async function identity(
  t: Tx,
  where: Prisma.SessionWhereInput,
  key = "",
  write = false,
): Promise<Context> {
  const query = {
    ...where,
    expires: { gt: new Date() },
    user: { active: true },
  };
  if (write) {
    const row = await t.session.findFirst({
      where: query,
      select: { tenantId: true },
    });
    if (!row) throw new UnauthorizedException();
    await lock(t, row.tenantId);
  }
  const s = await t.session.findFirst({
    where: query,
    include: {
      user: { select: { ...visibleUser, tenantId: true, grant_user: true } },
    },
  });
  if (!s) throw new UnauthorizedException();
  const { tenantId, user } = s;
  const workspace = await t.tenant.findUniqueOrThrow({
    where: { id: tenantId },
  });
  plan(workspace.code, workspace.plan);
  const sites =
    user.role === "Admin"
      ? (
          await t.warehouse.findMany({
            where: { tenantId },
            select: { id: true },
          })
        ).map((w) => w.id)
      : user.grant_user.map((g) => g.warehouseId);
  return { t, tenantId, user, sites, sessionId: s.id, key };
}
type Handler = (c: Context, input: any) => Promise<any>;
export const commands: Record<string, { schema: z.ZodType; handle: Handler }> =
  {};
export function command<S extends z.ZodType>(
  name: string,
  schema: S,
  handle: (c: Context, input: z.output<S>) => Promise<any>,
) {
  commands[name] = { schema, handle };
}
export const updates = new EventTarget();
export async function execute(c: Context, action: string, input: unknown) {
  const { t, tenantId, user, key } = c;
  c.postings = [];
  const spec = found(Object.hasOwn(commands, action) ? commands[action] : null);
  const data = spec.schema.parse(input);
  const digest = sha(
    action +
      JSON.stringify(data, (k, v) =>
        /password|secret/i.test(k) ? undefined : v,
      ),
  );
  const prior = await t.audit.findFirst({
    where: { tenantId, actorId: user.id, key },
  });
  if (prior) {
    conflict(
      prior.digest === digest,
      "This key has already been used for a different operation",
    );
    if (prior.warehouseId) site(c, prior.warehouseId);
    return prior.result;
  }
  await entitlement(t, tenantId, action);
  const result = await spec.handle(c, data);
  const details = JSON.parse(
    JSON.stringify(data, (k, v) =>
      /password|secret/i.test(k) ? undefined : v,
    ),
  );
  const audit = await t.audit.create({
    data: {
      tenantId,
      actorId: user.id,
      warehouseId: c.warehouseId,
      documentId: c.documentId,
      action,
      key,
      digest,
      result: json(result),
      details,
    },
  });
  if (
    [
      "products",
      "import",
      "opening",
      "adjust",
      "receive",
      "putaway",
      "dispatch",
      "issue",
      "button",
      "inspect-return",
      "confirm-count",
      "receive-transfer",
      "reverse",
      "return",
      "inspect",
      "send-transfer",
    ].includes(action)
  ) {
    const targets = await t.connection.findMany({
      where: { tenantId, enabled: true },
    });
    if (targets.length) {
      const movements = c.postings?.length
        ? await t.movement.findMany({
            where: { tenantId, id: { in: c.postings } },
            include: {
              balance: {
                include: {
                  product: true,
                  bin: { include: { warehouse: true } },
                },
              },
            },
          })
        : [];
      const journal = movements.map(({ balance: b, ...m }) => ({
        ...m,
        sku: b.product.sku,
        unit: b.product.unit,
        bin: b.bin.code,
        warehouse: b.bin.warehouse.code,
        batch: b.batch,
        serial: b.serial,
        status: b.status,
      }));
      for (const target of targets) {
        await t.delivery.create({
          data: {
            tenantId,
            connectionId: target.id,
            auditId: audit.id,
            state: "Pending",
            payload: json({
              id: audit.id,
              action,
              time: audit.createdAt,
              warehouseId: c.warehouseId,
              documentId: c.documentId,
              details,
              result,
              journal,
            }),
          },
        });
      }
    }
  }
  return result;
}
export async function runCommand(
  token: string,
  key: string,
  action: string,
  input: unknown,
) {
  check(/^[\w-]{8,100}$/.test(key), "Supply a unique Idempotency-Key header");
  const { tenantId, result } = await db.$transaction(
    async (t) => {
      const c = await identity(t, { token: sha(token) }, key, true);
      const result = await execute(c, action, input);
      return { tenantId: c.tenantId, result };
    },
    { timeout: 20000, maxWait: 10000 },
  );
  updates.dispatchEvent(new Event(tenantId));
  return result;
}
