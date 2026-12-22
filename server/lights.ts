import { z } from "zod";
import { connect } from "mqtt";
import {
  uid,
  qty,
  title,
  sha,
  db,
  identity,
  execute,
  updates,
  permit,
  allow,
  command,
  found,
  conflict,
  check,
} from "./core";
import { getBin } from "./catalog";
import { docId, document, balance } from "./inventory";
import { allocations, unexpired } from "./outbound";
import { issue, employee } from "./materials";
import { featureEnabled } from "./access";

command(
  "devices",
  z.strictObject({
    binId: uid,
    name: title,
    secret: z.string().min(24).max(128),
  }),
  async (c, { binId, name, secret }) => {
    permit(c, "Integration", "Manager");
    await getBin(c, binId);
    return c.t.device.create({
      data: { tenantId: c.tenantId, binId, name, secretHash: sha(secret) },
      select: { id: true, binId: true, name: true },
    });
  },
);
const light = docId.extend({ allocationId: uid, quantity: qty.max(9999) });
command("light", light, async (c, { id, allocationId, quantity }) => {
  permit(c, "Employee", "Manager", "Storekeeper");
  const doc = await document(c, id, ["Material"], ["Reserved", "Partial"]);
  unexpired(doc);
  allow(doc.employeeId === c.user.id);
  await employee(c, c.user.id, doc.warehouseId);
  const a = found(allocations(doc).find((v) => v.id === allocationId));
  check(quantity <= a.reserved, "Quantity exceeds reservation");
  const b = await balance(c, a.balanceId);
  const device = found(
    await c.t.device.findFirst({
      where: { tenantId: c.tenantId, binId: b.binId },
    }),
  );
  conflict(
    device.lastSeen && Date.now() - device.lastSeen.getTime() < 45000,
    "Controller offline",
  );
  const pending = await c.t.command.findFirst({
    where: {
      tenantId: c.tenantId,
      state: "Pending",
      OR: [{ deviceId: device.id }, { session: { userId: c.user.id } }],
    },
    select: { deviceId: true },
  });
  conflict(
    !pending,
    pending?.deviceId === device.id
      ? "This controller already has an active pick"
      : "Finish or stop your active light before starting another",
  );
  return c.t.command.create({
    data: {
      tenantId: c.tenantId,
      deviceId: device.id,
      sessionId: c.sessionId,
      allocationId,
      quantity,
      state: "Pending",
      expires: new Date(Date.now() + 60000),
    },
  });
});
command(
  "stop-light",
  docId.extend({ allocationId: uid.optional() }),
  async (c, { id, allocationId }) => {
    permit(c, "Employee", "Manager", "Storekeeper");
    const d = await document(c, id, ["Material"], ["Reserved", "Partial"]);
    const ids = allocations(d).map((a) => a.id);
    return c.t.command.updateMany({
      where: {
        tenantId: c.tenantId,
        allocationId: {
          in: allocationId ? ids.filter((id) => id === allocationId) : ids,
        },
        state: "Pending",
      },
      data: { state: "Cancelled" },
    });
  },
);
const evidence = z.strictObject({
  deviceId: uid,
  commandId: uid,
  quantity: qty,
  binId: uid,
  productId: uid,
  ok: z.boolean(),
});
command("button", evidence, async (c, data) => {
  const { tenantId, t } = c;
  const cmd = found(
    await t.command.findFirst({
      where: {
        id: data.commandId,
        tenantId,
        deviceId: data.deviceId,
        sessionId: c.sessionId,
      },
      include: {
        device: true,
        allocation: { include: { line: true, balance: true } },
      },
    }),
  );
  const a = cmd.allocation;
  conflict(
    cmd.state === "Pending" && cmd.expires > new Date(),
    "Command closed",
  );
  check(
    data.quantity === cmd.quantity &&
      data.binId === cmd.device.binId &&
      data.binId === a.balance.binId &&
      data.productId === a.line.productId,
    "Command mismatch",
  );
  check(data.ok, "Controller reported failure");
  const result = await issue(
    c,
    {
      id: a.line.documentId,
      allocationId: a.id,
      quantity: data.quantity,
      method: "QR",
      close: false,
    },
    true,
  );
  await t.command.update({
    where: { tenantId, id: cmd.id },
    data: { state: "Confirmed" },
  });
  return result;
});
const packet = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("heartbeat"),
    secret: title,
    firmware: title,
  }),
  z.strictObject({
    kind: z.literal("lit"),
    commandId: uid,
    secret: title,
  }),
  evidence
    .omit({ deviceId: true })
    .extend({ kind: z.literal("ack"), secret: title }),
]);
export async function onPacket(deviceId: string, input: unknown) {
  const msg = packet.parse(input);
  const device = found(
    await db.device.findFirst({
      where: { id: uid.parse(deviceId), secretHash: sha(msg.secret) },
    }),
  );
  const { tenantId } = device;
  if (msg.kind === "heartbeat") {
    const wasOnline =
      device.lastSeen && Date.now() - device.lastSeen.getTime() < 45000;
    await db.device.update({
      where: { id: deviceId, tenantId },
      data: { lastSeen: new Date(), firmware: msg.firmware },
    });
    if (!wasOnline) updates.dispatchEvent(new Event(tenantId));
    return;
  }
  if (msg.kind === "lit") {
    const { count } = await db.command.updateMany({
      where: {
        id: msg.commandId,
        tenantId,
        deviceId,
        litAt: null,
        state: "Pending",
        expires: { gt: new Date() },
      },
      data: { litAt: new Date() },
    });
    if (count) updates.dispatchEvent(new Event(tenantId));
    return;
  }
  const { kind, secret, ...data } = msg;
  const cmd = found(
    await db.command.findFirst({
      where: { id: msg.commandId, tenantId, deviceId },
    }),
  );
  if (!data.ok) {
    await db.command.updateMany({
      where: {
        tenantId,
        id: cmd.id,
        state: "Pending",
        expires: { gt: new Date() },
      },
      data: { state: "Failed", error: "Device declined command" },
    });
  } else
    await db.$transaction(async (t) => {
      const c = await identity(
        t,
        { id: cmd.sessionId, tenantId },
        "button-" + cmd.id,
        true,
      );
      await execute(c, "button", { ...data, deviceId });
    });
  updates.dispatchEvent(new Event(tenantId));
  return db.command.findFirst({
    where: { id: cmd.id, tenantId, deviceId },
    select: { id: true, state: true, error: true },
  });
}
export async function lightTick(send?: (topic: string, data: string) => void) {
  const now = new Date();
  const expired = await db.command.updateManyAndReturn({
    where: { state: "Pending", expires: { lte: now } },
    data: { state: "Expired", error: "Acknowledgement timed out" },
    select: { tenantId: true },
  });
  for (const tenant of new Set(expired.map((command) => command.tenantId))) {
    updates.dispatchEvent(new Event(tenant));
  }
  if (!send) return;
  // Clear cancelled lamps before sending another command. Retrying a clear
  // until its original expiry is safe because the tray matches the command ID.
  const cancelled = await db.command.findMany({
    where: { state: "Cancelled", expires: { gt: now }, attempts: { gt: 0 } },
    select: { id: true, deviceId: true },
  });
  for (const cmd of cancelled) send("swos/" + cmd.deviceId + "/clear", cmd.id);
  const commands = await db.command.findMany({
    where: { state: "Pending", expires: { gt: now }, attempts: { lt: 6 } },
    include: {
      tenant: { select: { code: true, plan: true } },
      device: true,
      allocation: { include: { balance: { include: { product: true } } } },
    },
  });
  for (const cmd of commands) {
    if (!featureEnabled(cmd.tenant.code, cmd.tenant.plan, "hardware")) continue;
    const b = cmd.allocation.balance;
    const { count } = await db.command.updateMany({
      where: { id: cmd.id, state: "Pending", attempts: cmd.attempts },
      data: { attempts: { increment: 1 } },
    });
    if (count)
      send(
        "swos/" + cmd.deviceId + "/command",
        JSON.stringify({
          commandId: cmd.id,
          quantity: cmd.quantity,
          productId: b.productId,
          binId: b.binId,
          sku: b.product.sku,
          ttl: Math.max(0, cmd.expires.getTime() - Date.now()),
        }),
      );
  }
}
export function startLights() {
  if (!process.env.MQTT_URL) return;
  const client = connect(process.env.MQTT_URL, {
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
  });
  client.on("connect", () => client.subscribe("swos/+/event", { qos: 1 }));
  client.on("error", () => console.warn("Broker unavailable"));
  client.on("message", async (topic, buf) => {
    try {
      const deviceId = topic.split("/")[1];
      const packet = JSON.parse(buf.toString());
      const outcome = await onPacket(deviceId, packet);
      if (packet.kind === "ack") {
        if (outcome && process.env.SWOS_PICKLAB === "1") {
          client.publish(
            "swos/" + deviceId + "/outcome",
            JSON.stringify(outcome),
            { qos: 1 },
          );
        }
        client.publish("swos/" + deviceId + "/clear", packet.commandId, {
          qos: 1,
        });
      }
    } catch {
      console.warn("Controller event rejected");
    }
  });
  let polling = false;
  setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      await lightTick(
        client.connected
          ? (topic, data) => client.publish(topic, data, { qos: 1 })
          : undefined,
      );
      if (client.connected && process.env.SWOS_PICKLAB === "1") {
        // Repeat recent terminal results so a reconnect can recover an outcome.
        const closed = await db.command.findMany({
          where: {
            expires: { gt: new Date(Date.now() - 90000) },
            state: { not: "Pending" },
          },
          select: { id: true, state: true, error: true, deviceId: true },
        });
        for (const { deviceId, ...outcome } of closed) {
          client.publish(
            "swos/" + deviceId + "/outcome",
            JSON.stringify(outcome),
            { qos: 1 },
          );
        }
      }
    } catch {
      console.warn("Device poll failed");
    } finally {
      polling = false;
    }
  }, 5000).unref();
}
