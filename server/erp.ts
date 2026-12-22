import { featureEnabled } from "./access";
import { Queue, Worker } from "bullmq";
import { z } from "zod";
import {
  db,
  command,
  uid,
  title,
  permit,
  check,
  conflict,
  found,
  updates,
  Context,
} from "./core";
const profile = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/);
const target = z.strictObject({
  tenant: title,
  url: z.url(),
  token: title,
  driver: z.enum(["REST", "TallyBridge", "SAPBridge"]),
});
function resolveProfile(key: string, tenant: string) {
  const profiles = JSON.parse(process.env.ERP_PROFILES || "{}");
  const config = target.parse(profiles[key]);
  check(config.tenant === tenant, "Profile not provisioned for this tenant");
  const url = new URL(config.url);
  check(
    url.protocol === "https:" ||
      (!process.env.NODE_ENV?.includes("production") &&
        url.hostname === "127.0.0.1"),
    "HTTPS required",
  );
  return config;
}
command(
  "connections",
  z.strictObject({ profile, name: title, mapping: z.record(title, title) }),
  async (c, data) => {
    permit(c);
    const tenant = await c.t.tenant.findUniqueOrThrow({
      where: { id: c.tenantId },
    });
    resolveProfile(data.profile, tenant.code);
    check(!!data.mapping.company, "Map the external company");
    return c.t.connection.create({ data: { tenantId: c.tenantId, ...data } });
  },
);
command(
  "toggle-connection",
  z.strictObject({ id: uid, enabled: z.boolean() }),
  async (c, { id, enabled }) => {
    permit(c);
    return c.t.connection.update({
      where: { id, tenantId: c.tenantId },
      data: { enabled },
    });
  },
);
command("retry", z.strictObject({ id: uid }), async (c, { id }) => {
  permit(c);
  const row = found(
    await c.t.delivery.findFirst({ where: { tenantId: c.tenantId, id } }),
  );
  conflict(
    ["Failed", "Retry"].includes(row.state),
    "Only failed deliveries may be retried",
  );
  return c.t.delivery.update({
    where: { id, tenantId: c.tenantId },
    data: { state: "Pending", retryAt: new Date() },
  });
});
function xml(value: unknown) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
// The TDL bridge accepts a site-approved custom report. Never submit a generic accounting voucher directly.
export function tallyEnvelope(event: unknown, company: string) {
  return (
    "<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>SWOS Events</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>" +
    xml(company) +
    "</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA><TALLYMESSAGE><SWOSEVENT>" +
    xml(JSON.stringify(event)) +
    "</SWOSEVENT></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>"
  );
}
const adapters = {
  REST: (event: any) => ({
    type: "application/json",
    body: JSON.stringify(event),
  }),
  SAPBridge: (event: any) => ({
    type: "application/json",
    body: JSON.stringify({
      ExternalID: event.id,
      CompanyCode: event.mapping.company,
      WarehouseEvent: JSON.stringify(event),
    }),
  }),
  TallyBridge: (event: any) => ({
    type: "application/xml",
    body: tallyEnvelope(event, event.mapping.company),
  }),
};
async function send(row: any, verify = false) {
  const config = resolveProfile(row.connection.profile, row.tenant.code);
  const event = { ...row.payload, mapping: row.connection.mapping };
  const { type, body } = adapters[config.driver](event);
  const response = await fetch(config.url + (verify ? "/" + row.auditId : ""), {
    method: verify ? "GET" : "POST",
    redirect: "error",
    body: verify ? undefined : body,
    headers: {
      Authorization: "Bearer " + config.token,
      "Idempotency-Key": row.auditId,
      "Content-Type": type,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const receipt = z
    .object({ id: uid, reference: title })
    .parse(await response.json());
  if (receipt.id !== row.auditId) throw Error("Unexpected event");
  return receipt.reference;
}
const include = {
  tenant: { select: { code: true, plan: true } },
  connection: true,
};
command(
  "verify-delivery",
  z.strictObject({ id: uid, reference: title }),
  async (c, { id, reference }) => {
    permit(c);
    const d = found(
      await c.t.delivery.findFirst({
        where: { id, tenantId: c.tenantId, state: "Delivered" },
      }),
    );
    conflict(d.reference === reference, "External reference mismatch");
    return { id, matched: true };
  },
);
export async function deliver(id: string) {
  const delivery = await db.delivery.findUnique({ where: { id }, include });
  if (
    !delivery ||
    !featureEnabled(delivery.tenant.code, delivery.tenant.plan, "erp")
  )
    return;
  const claim = await db.delivery.updateMany({
    where: {
      id,
      connection: { enabled: true },
      state: { in: ["Pending", "Retry", "Sending"] },
      retryAt: { lte: new Date() },
    },
    data: {
      state: "Sending",
      retryAt: new Date(Date.now() + 60000),
      attempts: { increment: 1 },
    },
  });
  if (!claim.count) return;
  const row = await db.delivery.findUniqueOrThrow({ where: { id }, include });
  const where = { id, state: "Sending", attempts: row.attempts };
  try {
    const reference = await send(row);
    await db.delivery.updateMany({
      where,
      data: { state: "Delivered", reference, error: "" },
    });
  } catch (e: any) {
    const error = /^HTTP \d+$/.test(e.message)
      ? e.message
      : "No valid acknowledgement";
    await db.delivery.updateMany({
      where,
      data: {
        state: row.attempts >= 6 ? "Failed" : "Retry",
        error,
        retryAt: new Date(
          Date.now() + Math.min(900000, 5000 * 2 ** row.attempts),
        ),
      },
    });
  }
  updates.dispatchEvent(new Event(row.tenantId));
}
export async function checkReceipt(id: string) {
  const row = await db.delivery.findUniqueOrThrow({
    where: { id, state: "Delivered" },
    include,
  });
  return (await send(row, true)) === row.reference;
}
export function startDeliveries() {
  const redis = process.env.REDIS_URL;
  const connection = redis ? { url: redis } : undefined;
  const queue = connection ? new Queue("warehouse-erp", { connection }) : null;
  if (connection) {
    const worker = new Worker("warehouse-erp", (job) => deliver(job.data.id), {
      connection,
      concurrency: 4,
    });
    worker.on("error", () => console.error("ERP worker unavailable"));
    queue!.on("error", () => console.error("ERP queue unavailable"));
  }
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const connectedTenants = await db.tenant.findMany({
        where: { connection_tenant: { some: { enabled: true } } },
        select: { id: true, code: true, plan: true },
      });
      const activeTenants = connectedTenants
        .filter((workspace) =>
          featureEnabled(workspace.code, workspace.plan, "erp"),
        )
        .map((workspace) => workspace.id);
      if (!activeTenants.length) return;
      const list = await db.delivery.findMany({
        where: {
          tenantId: { in: activeTenants },
          connection: { enabled: true },
          state: { in: ["Pending", "Retry", "Sending"] },
          retryAt: { lte: new Date() },
        },
        orderBy: { createdAt: "asc" },
        take: 30,
      });
      for (const d of list) {
        if (queue)
          await queue.add(
            "deliver",
            { id: d.id },
            { jobId: d.id, removeOnComplete: true, removeOnFail: true },
          );
        else await deliver(d.id);
      }
    } catch {
      console.error("ERP poll failed");
    } finally {
      running = false;
    }
  }, 4000).unref();
}
