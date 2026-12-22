import { z } from "zod";
import {
  Context,
  uid,
  title,
  qty,
  count,
  note,
  date,
  command,
  permit,
  check,
  found,
} from "./core";
import { getBin } from "./catalog";
import {
  document,
  createDoc,
  lines,
  setStatus,
  docId,
  balance,
  bucket,
  postStock,
  move,
  lotFields,
  lot,
  compatible,
  usable,
} from "./inventory";
export const order = z.strictObject({
  warehouseId: uid,
  partyId: uid,
  lines,
  reference: note,
  due: date,
  note,
  priority: z.enum(["Normal", "High", "Urgent"]).default("Normal"),
});
export async function createOrder(
  c: Context,
  type: "Purchase" | "Sale",
  data: z.output<typeof order>,
) {
  const { warehouseId, lines, ...options } = data;
  found(
    await c.t.party.findFirst({
      where: {
        tenantId: c.tenantId,
        id: data.partyId,
        kind: type === "Purchase" ? "Supplier" : "Customer",
      },
    }),
  );
  return createDoc(
    c,
    type,
    type === "Purchase" ? "Ordered" : "Pending",
    warehouseId,
    lines,
    options,
  );
}
command("purchases", order, async (c, data) => {
  permit(c, "Manager", "Purchase");
  return createOrder(c, "Purchase", data);
});
command(
  "arrival",
  docId.extend({ vehicle: title, invoice: title }),
  async (c, { id, ...meta }) => {
    permit(c, "Manager", "Purchase", "Storekeeper");
    await document(c, id, ["Purchase"], ["Ordered"]);
    return setStatus(c, "Arrived", { meta });
  },
);
command(
  "receive",
  docId.extend({
    lineId: uid,
    binId: uid,
    quantity: qty,
    finish: z.boolean(),
    ...lotFields,
  }),
  async (c, { id, lineId, binId, quantity, finish, ...input }) => {
    permit(c, "Manager", "Storekeeper", "Purchase");
    const d = await document(c, id, ["Purchase"], ["Arrived", "Receiving"]);
    const l = found(d.line_document.find((x) => x.id === lineId));
    check(!l.sourceId || l.received < l.requested, "Line already received");
    const storage = await getBin(c, binId);
    check(storage.warehouseId === d.warehouseId, "Wrong warehouse");
    const v = lot({
      batch: input.batch || l.batch,
      serial: input.serial || l.serial,
      expiry: input.expiry || l.expiry,
    });
    const b = await bucket(c, binId, l.productId, "Inspection", v);
    check(
      !l.sourceId || l.sourceId === b.id,
      "Partial receipts must share one bin and lot per line",
    );
    const movement = await postStock(c, b.id, {
      action: "GRN",
      delta: quantity,
      lineId,
      reason: d.number,
    });
    const received = l.received + quantity;
    await c.t.line.update({
      where: { tenantId: c.tenantId, id: lineId },
      data: { ...v, received, sourceId: b.id },
    });
    const complete = d.line_document.every((i) =>
      i.id === l.id ? received >= i.requested : i.received >= i.requested,
    );
    await setStatus(c, finish || complete ? "Inspection" : "Receiving");
    return { movement, variance: received - l.requested };
  },
);
command(
  "inspect",
  docId.extend({ lineId: uid, accepted: count, rejected: count }),
  async (c, { id, lineId, accepted, rejected }) => {
    permit(c, "Manager", "Inventory", "Storekeeper");
    const d = await document(c, id, ["Purchase"], ["Inspection"]);
    const l = found(d.line_document.find((x) => x.id === lineId));
    check(
      l.received > 0 &&
        !l.accepted &&
        !l.rejected &&
        accepted + rejected === l.received,
      "Classify all received units exactly once",
    );
    const source = await balance(c, found(l.sourceId));
    if (rejected)
      await move(c, source, source.binId, "Rejected", rejected, "Reject", l.id);
    await c.t.line.update({
      where: { tenantId: c.tenantId, id: l.id },
      data: { accepted, rejected },
    });
    const done = d.line_document.every(
      (i) => i.id === l.id || i.accepted + i.rejected === i.received,
    );
    return setStatus(
      c,
      !done
        ? "Inspection"
        : accepted || d.line_document.some((i) => i.accepted)
          ? "Putaway"
          : "Completed",
    );
  },
);
command(
  "putaway",
  docId.extend({ lineId: uid, binId: uid.optional(), quantity: qty }),
  async (c, { id, lineId, binId, quantity }) => {
    permit(c, "Manager", "Inventory", "Storekeeper");
    const d = await document(c, id, ["Purchase"], ["Putaway"]);
    const l = found(d.line_document.find((x) => x.id === lineId));
    check(quantity <= l.accepted - l.processed, "Exceeds accepted quantity");
    const b = await balance(c, found(l.sourceId));
    const options = await c.t.bin.findMany({
      where: { tenantId: c.tenantId, warehouseId: d.warehouseId, id: binId },
      include: { balance_bin: { where: { status: { not: "Transit" } } } },
      orderBy: { priority: "asc" },
    });
    const eligible = options.filter(
      (o) =>
        compatible(o, b.product) &&
        o.balance_bin.reduce((s, v) => s + v.physical, 0) + quantity <=
          o.capacity,
    );
    const target = found(
      eligible.find((o) =>
        o.balance_bin.some((v) => v.productId === l.productId && v.physical),
      ) || eligible[0],
    );
    const movement = await move(
      c,
      b,
      target.id,
      "Available",
      quantity,
      "Putaway",
      l.id,
    );
    await c.t.line.update({
      where: { tenantId: c.tenantId, id: l.id },
      data: { processed: { increment: quantity } },
    });
    const done = d.line_document.every(
      (i) => i.processed + (i.id === l.id ? quantity : 0) === i.accepted,
    );
    await setStatus(c, done ? "Completed" : "Putaway");
    return { movement, targetId: target.id };
  },
);
export async function replenish(c: Context, balanceId: string) {
  const b = await balance(c, balanceId);
  if (b.bin.kind !== "Picking" || !b.product.minimum) return;
  const { t, tenantId } = c;
  const existing = await t.line.findFirst({
    where: {
      tenantId,
      productId: b.productId,
      targetId: b.binId,
      document: {
        type: "Replenishment",
        status: { in: ["Pending", "Reserved", "In transit"] },
      },
    },
  });
  if (existing) return;
  const total = await t.balance.aggregate({
    where: {
      tenantId,
      productId: b.productId,
      binId: b.binId,
      status: "Available",
    },
    _sum: { physical: true },
  });
  const need = b.product.minimum - (total._sum.physical || 0);
  if (need <= 0) return;
  const candidates = await t.balance.findMany({
    where: {
      tenantId,
      productId: b.productId,
      bin: {
        warehouseId: b.bin.warehouseId,
        kind: "Reserve",
        restricted: false,
      },
    },
    orderBy: { receivedAt: "asc" },
  });
  const source = candidates.find((s) => usable(s) && s.physical > s.reserved);
  if (!source) return;
  const original = c.documentId;
  await createDoc(
    c,
    "Replenishment",
    "Pending",
    b.bin.warehouseId,
    [
      {
        sourceId: source.id,
        targetId: b.binId,
        productId: b.productId,
        quantity: Math.min(need, source.physical - source.reserved),
      },
    ],
    { destinationId: b.bin.warehouseId },
  );
  c.documentId = original;
}
