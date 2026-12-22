import {
  Body,
  Controller,
  Get,
  Post,
  HttpCode,
  Req,
  Res,
  Param,
  UnauthorizedException,
} from "@nestjs/common";
import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  code,
  check,
  conflict,
  db,
  found,
  lock,
  passwordHash,
  sha,
  title,
  uid,
  updates,
} from "./core";
import { configuredPlan, planSchema, secondFactor } from "./access";

const password = z.string().min(16).max(200);
const login = title.toLowerCase();
const credentials = z.strictObject({
  login,
  password,
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
const newTenant = z.strictObject({
  name: title,
  code,
  adminLogin: login,
  adminPassword: password,
  policy: planSchema,
});
const planEntitlements = planSchema.omit({ status: true, expires: true });
const planTemplate = z.strictObject({
  code,
  name: title,
  durationDays: z.number().int().min(1).max(3650),
  trialDays: z.number().int().min(0).max(365),
  available: z.boolean(),
  entitlements: planEntitlements,
  price: z
    .strictObject({
      currency: z.string().regex(/^[A-Z]{3}$/),
      minorUnits: z.number().int().min(0).max(2147483647),
    })
    .optional(),
});
const changeSubscription = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("assign"),
    planId: uid,
    trial: z.boolean(),
    expectedExpiry: z.iso.date().nullable(),
  }),
  z.strictObject({
    action: z.literal("renew"),
    expectedExpiry: z.iso.date().nullable(),
  }),
]);
type SubscriptionChange = z.infer<typeof changeSubscription>;

function endDate(startDate: string, days: number) {
  const date = new Date(startDate + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const cookie = "swos_platform";
const cookiePath = "/api/v1/platform";
const sessionToken = (req: Request) =>
  sha(
    req.headers.cookie?.match(
      /(?:^|; *)swos_platform=([a-f0-9]{64})(?:;|$)/,
    )?.[1] || "",
  );

async function requireOperator(req: Request) {
  const session = await db.platformSession.findFirst({
    where: { token: sessionToken(req), expires: { gt: new Date() } },
    select: { operator: { select: { id: true, login: true } } },
  });
  if (!session) throw new UnauthorizedException("Super Admin sign-in required");
  return session.operator;
}

@Controller("api/v1/platform")
export class PlatformApi {
  @Post("login")
  @HttpCode(200)
  async signIn(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = credentials.parse(body);
    const operator = await db.platformOperator.findUnique({
      where: { login: input.login },
    });
    const actual = await passwordHash(
      input.password,
      operator?.hash.split(".")[0],
    );
    if (
      !operator ||
      !timingSafeEqual(Buffer.from(operator.hash), Buffer.from(actual))
    ) {
      throw new UnauthorizedException("Invalid Super Admin credentials");
    }
    const otpKey = secondFactor("PLATFORM", operator.login, input.otp);
    const token = randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + 2 * 3600000);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PlatformOperator" WHERE id = ${operator.id}::uuid FOR UPDATE`;
      if (
        otpKey &&
        (await tx.platformAudit.findFirst({
          where: {
            operatorId: operator.id,
            action: "Sign in",
            details: { path: ["otp"], equals: otpKey },
          },
        }))
      )
        throw new UnauthorizedException("Use a fresh authenticator code");
      await tx.platformSession.create({
        data: { token: sha(token), expires, operatorId: operator.id },
      });
      await tx.platformAudit.create({
        data: {
          action: "Sign in",
          target: "Platform",
          operatorId: operator.id,
          details: otpKey ? { otp: otpKey } : {},
        },
      });
    });
    response.cookie(cookie, token, {
      path: cookiePath,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      expires,
    });
    return { ok: true };
  }

  @Post("logout")
  @HttpCode(200)
  async signOut(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await db.platformSession.deleteMany({
      where: { token: sessionToken(request) },
    });
    response.clearCookie(cookie, { path: cookiePath });
    return { ok: true };
  }

  @Get("workspaces")
  async list(@Req() request: Request) {
    const operator = await requireOperator(request);
    const rows = await db.tenant.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        plan: true,
        createdAt: true,
        subscriptionPlan: {
          select: { id: true, code: true, name: true, durationDays: true },
        },
        _count: {
          select: {
            company_tenant: true,
            branch_tenant: true,
            warehouse_tenant: true,
            user_tenant: true,
          },
        },
      },
    });
    const audit = await db.platformAudit.findMany({
      where: { action: { not: "Sign in" } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        action: true,
        target: true,
        createdAt: true,
        operator: { select: { login: true } },
      },
    });
    const subscriptionPlans = await db.subscriptionPlan.findMany({
      orderBy: { code: "asc" },
    });
    return {
      operator: operator.login,
      workspaces: rows.map((row) => ({
        ...row,
        plan: configuredPlan(row.code, row.plan) || { status: "active" },
      })),
      audit,
      subscriptionPlans,
    };
  }
  @Post("subscription-plans")
  async createPlan(@Req() request: Request, @Body() body: unknown) {
    const operator = await requireOperator(request);
    const data = planTemplate.parse(body);
    return db.$transaction(async (tx) => {
      const created = await tx.subscriptionPlan.create({ data });
      await tx.platformAudit.create({
        data: {
          action: "Created subscription plan",
          operatorId: operator.id,
          target: created.code,
          details: data,
        },
      });
      return created;
    });
  }

  @Post("subscription-plans/:id")
  async updatePlan(
    @Req() request: Request,
    @Param("id") input: string,
    @Body() body: unknown,
  ) {
    const operator = await requireOperator(request);
    const id = uid.parse(input);
    const data = planTemplate.omit({ code: true }).parse(body);
    return db.$transaction(async (tx) => {
      const changed = await tx.subscriptionPlan.update({
        where: { id },
        data: { ...data, price: data.price ?? Prisma.DbNull },
      });
      await tx.platformAudit.create({
        data: {
          action: "Updated subscription plan",
          operatorId: operator.id,
          target: changed.code,
          details: data,
        },
      });
      return changed;
    });
  }

  @Post("workspaces/:id/subscription")
  async changePlan(
    @Req() request: Request,
    @Param("id") input: string,
    @Body() body: unknown,
  ) {
    const operator = await requireOperator(request);
    const id = uid.parse(input);
    const change: SubscriptionChange = changeSubscription.parse(body);
    const result = await db.$transaction(async (tx) => {
      await lock(tx, id);
      const workspace = found(await tx.tenant.findUnique({ where: { id } }));
      const current = configuredPlan(workspace.code, workspace.plan);
      conflict(
        (current?.expires || null) === change.expectedExpiry,
        "Subscription changed. Refresh before saving.",
      );
      const planId =
        change.action === "assign"
          ? change.planId
          : workspace.subscriptionPlanId;
      check(planId, "Assign a subscription plan before renewing");
      const template = found(
        await tx.subscriptionPlan.findUnique({ where: { id: planId } }),
      );
      check(template.available, "This subscription plan is unavailable");
      const today = new Date().toISOString().slice(0, 10);
      const trial = change.action === "assign" && change.trial;
      if (trial)
        check(template.trialDays > 0, "This plan does not offer a trial");
      const carryExpiry =
        change.action === "renew" &&
        current?.expires &&
        current.expires >= today
          ? current.expires
          : undefined;
      const duration = trial ? template.trialDays : template.durationDays;
      const expires = endDate(
        carryExpiry || today,
        duration - (carryExpiry ? 0 : 1),
      );
      const features =
        change.action === "assign"
          ? planEntitlements.parse(template.entitlements)
          : current || {};
      const policy = planSchema.parse({
        ...features,
        status:
          current?.status === "suspended"
            ? "suspended"
            : trial
              ? "trial"
              : "active",
        expires,
      });
      await tx.tenant.update({
        where: { id },
        data: { subscriptionPlanId: template.id, plan: policy },
      });
      await tx.platformAudit.create({
        data: {
          operatorId: operator.id,
          target: workspace.code,
          action:
            change.action === "assign"
              ? "Assigned subscription"
              : "Renewed subscription",
          details: {
            template: template.code,
            before: current || {},
            after: policy,
          },
        },
      });
      return { id, policy };
    });
    updates.dispatchEvent(new Event(id));
    return result;
  }

  @Post("workspaces")
  async create(@Req() request: Request, @Body() body: unknown) {
    const operator = await requireOperator(request);
    const { name, code, adminLogin, adminPassword, policy } =
      newTenant.parse(body);
    const hash = await passwordHash(adminPassword);
    return db.$transaction(async (tx) => {
      const workspace = await tx.tenant.create({
        data: {
          name,
          code,
          plan: policy,
          company_tenant: { create: { name, code } },
          user_tenant: {
            create: {
              name: "Workspace Administrator",
              login: adminLogin,
              role: "Admin",
              hash,
            },
          },
        },
        select: { id: true, name: true, code: true },
      });
      await tx.platformAudit.create({
        data: {
          operatorId: operator.id,
          action: "Created workspace",
          target: code,
          details: { name, adminLogin, policy },
        },
      });
      return workspace;
    });
  }

  @Post("workspaces/:id/policy")
  async update(
    @Req() request: Request,
    @Param("id") input: string,
    @Body() body: unknown,
  ) {
    const operator = await requireOperator(request);
    const id = uid.parse(input);
    const policy = planSchema.parse(body);
    const result = await db.$transaction(async (tx) => {
      await lock(tx, id);
      const workspace = found(await tx.tenant.findUnique({ where: { id } }));
      await tx.tenant.update({ where: { id }, data: { plan: policy } });
      if (
        policy.status === "suspended" ||
        (policy.expires &&
          policy.expires < new Date().toISOString().slice(0, 10))
      ) {
        await tx.session.updateMany({
          where: { tenantId: id },
          data: { expires: new Date() },
        });
      }
      await tx.platformAudit.create({
        data: {
          operatorId: operator.id,
          action: "Updated feature access",
          target: workspace.code,
          details: {
            before: configuredPlan(workspace.code, workspace.plan) || {},
            after: policy,
          },
        },
      });
      return { id, policy };
    });
    updates.dispatchEvent(new Event(id));
    return result;
  }
}
