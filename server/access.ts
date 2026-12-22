import { z } from "zod";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { TOTP } from "otpauth";
import type { Tx } from "./core";

export const modules = [
  "catalog",
  "inventory",
  "inbound",
  "outbound",
  "staff",
  "hardware",
  "erp",
  "reports",
] as const;
export const planSchema = z.strictObject({
  users: z.number().int().positive().optional(),
  warehouses: z.number().int().positive().optional(),
  branches: z.number().int().positive().optional(),
  expires: z.iso.date().optional(),
  modules: z.array(z.enum(modules)).optional(),
  status: z.enum(["trial", "active", "suspended"]).default("active"),
});
const licensing = z.record(z.string(), planSchema);
export function configuredPlan(code: string, saved?: unknown) {
  return saved != null
    ? planSchema.parse(saved)
    : licensing.parse(JSON.parse(process.env.WORKSPACE_PLANS || "{}"))[code];
}
export function plan(code: string, saved?: unknown) {
  const policy = configuredPlan(code, saved);
  if (
    policy &&
    (policy.status === "suspended" ||
      (policy.expires &&
        policy.expires < new Date().toISOString().slice(0, 10)))
  )
    throw new ForbiddenException(
      "Workspace subscription inactive. Contact the operator.",
    );
  return policy;
}
export function featureEnabled(
  code: string,
  saved: unknown,
  feature: (typeof modules)[number],
) {
  const policy = configuredPlan(code, saved);
  return (
    !policy ||
    (policy.status !== "suspended" &&
      (!policy.expires ||
        policy.expires >= new Date().toISOString().slice(0, 10)) &&
      (!policy.modules || policy.modules.includes(feature)))
  );
}
const capabilities: Record<string, string[]> = {
  catalog: ["products", "categories", "import", "bins"],
  inventory: [
    "opening",
    "adjust",
    "reverse",
    "counts",
    "confirm-count",
    "transfers",
    "approve-transfer",
    "send-transfer",
    "receive-transfer",
  ],
  inbound: ["purchases", "arrival", "receive", "inspect", "putaway"],
  outbound: ["sales", "pick", "pack", "dispatch"],
  staff: ["requests", "approve", "reject", "issue", "short-pick"],
  hardware: ["devices", "light", "button"],
  erp: ["connections", "retry", "toggle-connection", "verify-delivery"],
};
export async function entitlement(t: Tx, tenantId: string, action: string) {
  const tenant = await t.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const rules = plan(tenant.code, tenant.plan);
  if (!rules) return;
  const where = { tenantId };
  const module = Object.entries(capabilities).find(([, actions]) =>
    actions.includes(action),
  )?.[0];
  if (module && rules.modules && !rules.modules.some((name) => name === module))
    throw new ForbiddenException("Module unavailable for this plan");
  if (
    (action === "users" &&
      rules.users &&
      (await t.user.count({ where })) >= rules.users) ||
    (action === "branches" &&
      rules.branches &&
      (await t.branch.count({ where })) >= rules.branches) ||
    (action === "warehouses" &&
      rules.warehouses &&
      (await t.warehouse.count({ where })) >= rules.warehouses)
  )
    throw new ForbiddenException("Workspace limit reached");
}
// Operator-managed enrollment. The secret comes from the deployment secret store.
export function secondFactor(tenant: string, login: string, token?: string) {
  const secret = JSON.parse(process.env.MFA_SECRETS || "{}")[
    tenant + "/" + login
  ];
  if (!secret) return;
  const otp = new TOTP({ secret, period: 30, digits: 6 });
  const timestamp = Date.now();
  const delta = token ? otp.validate({ token, timestamp, window: 1 }) : null;
  if (delta === null)
    throw new UnauthorizedException("A valid authenticator code is required");
  return "otp-" + (Math.floor(timestamp / 30000) + delta);
}
