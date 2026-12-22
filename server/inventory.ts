import { z } from "zod";
import { Allocation, Balance, Product, Bin, Line } from "@prisma/client";
import {
  Context,
  uid,
  qty,
  title,
  count,
  date,
  command,
  permit,
  site,
  found,
  check,
  conflict,
  today,
  allow,
} from "./core";
import { getBin, productById } from "./catalog";

export const lotFields = {
  batch: title.optional(),
  serial: title.optional(),
  expiry: date,
};
type Lot = { batch?: string; serial?: string; expiry?: string };
export const lot = (v: Lot) => ({
  batch: v.batch || "",
  serial: v.serial || "",
  expiry: v.expiry || "",
});
export const usable = (b: Balance) =>
  b.status === "Available" && (!b.expiry || b.expiry >= today());
export function compatible(b: Bin, p: Product) {
  return (
    !b.restricted &&
    (!b.categoryId || b.categoryId === p.categoryId) &&
    ["Picking", "Reserve", "Bulk"].includes(b.kind)
  );
}
export async function balance(c: Context, id: string) {
  const b = found(
    await c.t.balance.findFirst({
      where: { id, tenantId: c.tenantId },
      include: { bin: true, product: true },
    }),
  );
  site(c, b.bin.warehouseId);
  return b;
}
export async function bucket(
  c: Context,
  binId: string,
  productId: string,
  status: string,
  v: Lot,
  receivedAt?: Date,
) {
  const { t, tenantId } = c;
  const bin = await getBin(c, binId),
    p = await productById(c, productId);
  check(
    !bin.restricted && (!bin.categoryId || bin.categoryId === p.categoryId),
    "Storage prohibited",
  );
  check(
    status !== "Available" || compatible(bin, p),
    "Use an eligible storage bin",
  );
  const data = { tenantId, binId, productId, status, ...lot(v) };
  check(p.tracking !== "BATCH" || data.batch, "Batch required");
  check(p.tracking !== "SERIAL" || data.serial, "Serial required");
  check(p.policy !== "FEFO" || data.expiry, "Expiry required");
  return (
    (await t.balance.findFirst({ where: data })) ||
    t.balance.create({ data: { ...data, receivedAt } })
  );
}
type Posting = {
  action: string;
  delta: number;
  hold?: number;
  reason?: string;
  lineId?: string;
  allocationId?: string;
  method?: string;
  createdAt?: Date;
};
// The single write path for journal entries and stock projections. Caller holds the tenant row lock.
export async function postStock(c: Context, id: string, posting: Posting) {
  const { t, tenantId, user } = c;
  const b = await balance(c, id);
  const { delta, hold = 0 } = posting;
  check(
    Number.isSafeInteger(delta) &&
      Number.isSafeInteger(hold) &&
      !!(delta || hold),
    "Invalid movement",
  );
  const physical = b.physical + delta,
    reserved = b.reserved + hold;
  conflict(
    physical >= reserved && reserved >= 0,
    "Insufficient unreserved stock",
  );
  check(!b.serial || physical <= 1, "A serial represents one unit");
  if (hold > 0)
    check(usable(b) && compatible(b.bin, b.product), "Stock is unavailable");
  if (
    delta > 0 &&
    b.serial &&
    ["Opening", "Adjustment", "Reversal", "Count"].includes(posting.action)
  ) {
    const outstanding = await t.custody.findFirst({
      where: {
        tenantId,
        returnedAt: null,
        allocation: { balance: { productId: b.productId, serial: b.serial } },
      },
    });
    conflict(!outstanding, "Serial is in employee custody");
  }
  if (delta > 0 && b.status !== "Transit") {
    const totals = await t.balance.aggregate({
      where: { tenantId, binId: b.binId, status: { not: "Transit" } },
      _sum: { physical: true },
    });
    check(
      (totals._sum.physical || 0) + delta <= b.bin.capacity,
      "Bin capacity exceeded",
    );
  }
  await t.balance.update({
    where: { id, tenantId },
    data: { physical: { increment: delta }, reserved: { increment: hold } },
  });
  const movement = await t.movement.create({
    data: { tenantId, balanceId: id, actorId: user.id, hold, ...posting },
  });
  c.postings?.push(movement.id);
  return movement;
}
export async function move(
  c: Context,
  source: Balance,
  targetId: string,
  status: string,
  n: number,
  action: string,
  lineId: string,
  release = 0,
) {
  check(n > 0, "Quantity must be positive");
  await postStock(c, source.id, { action, delta: -n, hold: -release, lineId });
  const dest = await bucket(
    c,
    targetId,
    source.productId,
    status,
    source,
    source.receivedAt,
  );
  check(dest.id !== source.id, "Source and destination must differ");
  return postStock(c, dest.id, { action, delta: n, lineId });
}
export const docInclude = {
  line_document: {
    include: { allocation_line: { include: { custody_allocation: true } } },
  },
} as const;
export async function document(
  c: Context,
  id: string,
  types: string[],
  states: string[],
) {
  const doc = found(
    await c.t.document.findFirst({
      where: { tenantId: c.tenantId, id },
      include: docInclude,
    }),
  );
  site(c, doc.warehouseId);
  if (doc.destinationId) site(c, doc.destinationId);
  if (c.user.role === "Employee") allow(doc.employeeId === c.user.id);
  c.documentId = id;
  conflict(
    types.includes(doc.type) && states.includes(doc.status),
    "Document cannot perform this action",
  );
  return doc;
}
export type Doc = Awaited<ReturnType<typeof document>>;
export const lines = z
  .array(z.strictObject({ productId: uid, quantity: qty, ...lotFields }))
  .min(1)
  .max(60);
type Options = {
  employeeId?: string;
  partyId?: string;
  destinationId?: string;
  note?: string;
  due?: string;
  priority?: string;
  reference?: string;
};
export async function createDoc(
  c: Context,
  type: string,
  status: string,
  warehouseId: string,
  items: Array<
    Lot & {
      productId: string;
      quantity: number;
      sourceId?: string;
      targetId?: string;
      baseline?: number;
    }
  >,
  options: Options = {},
) {
  const { t, tenantId } = c;
  site(c, warehouseId);
  const w = await t.warehouse.findFirstOrThrow({
    where: { id: warehouseId, tenantId },
  });
  const number =
    type.slice(0, 3).toUpperCase() +
    "-" +
    w.code +
    "-" +
    String(1001 + (await t.document.count({ where: { tenantId } })));
  const doc = await t.document.create({
    data: {
      tenantId,
      warehouseId,
      type,
      status,
      number,
      creatorId: c.user.id,
      ...options,
    },
  });
  c.documentId = doc.id;
  for (const i of items) {
    await productById(c, i.productId);
    await t.line.create({
      data: {
        tenantId,
        documentId: doc.id,
        productId: i.productId,
        requested: i.quantity,
        ...lot(i),
        baseline: i.baseline,
        sourceId: i.sourceId,
        targetId: i.targetId,
      },
    });
  }
  return document(c, doc.id, [type], [status]);
}
export const setStatus = (c: Context, status: string, more = {}) =>
  c.t.document.update({
    where: { tenantId: c.tenantId, id: found(c.documentId) },
    data: { status, ...more },
  });
export async function reserve(
  c: Context,
  line: Line,
  warehouseId: string,
  n: number,
  preferred?: string,
) {
  const { t, tenantId } = c,
    p = await productById(c, line.productId);
  check(n <= line.requested && n > 0, "Invalid approval quantity");
  const candidates = await t.balance.findMany({
    where: {
      tenantId,
      productId: p.id,
      bin: { warehouseId },
      status: "Available",
      physical: { gt: 0 },
      id: preferred,
      batch: line.batch || undefined,
      serial: line.serial || undefined,
      expiry: line.expiry || undefined,
    },
    include: { bin: true },
    orderBy: [
      ...(p.policy === "FEFO" ? [{ expiry: "asc" as const }] : []),
      { receivedAt: "asc" },
      { id: "asc" },
    ],
  });
  let left = n;
  for (const b of candidates) {
    if (!usable(b) || !compatible(b.bin, p)) continue;
    const take = Math.min(b.physical - b.reserved, left);
    if (!take) continue;
    const a = await t.allocation.create({
      data: {
        tenantId,
        balanceId: b.id,
        lineId: line.id,
        allocated: take,
        reserved: take,
      },
    });
    await postStock(c, b.id, {
      action: "Reserve",
      delta: 0,
      hold: take,
      lineId: line.id,
      allocationId: a.id,
    });
    left -= take;
    if (!left) break;
  }
  conflict(!left, "Insufficient eligible stock for " + p.sku);
  await t.line.update({
    where: { tenantId, id: line.id },
    data: { approved: n },
  });
}
export async function releaseAllocation(
  c: Context,
  a: Allocation,
  reason?: string,
) {
  if (!a.reserved) return;
  await postStock(c, a.balanceId, {
    action: "Release",
    delta: 0,
    hold: -a.reserved,
    lineId: a.lineId,
    allocationId: a.id,
    reason,
  });
  await c.t.allocation.update({
    where: { tenantId: c.tenantId, id: a.id },
    data: { reserved: 0 },
  });
  await c.t.command.updateMany({
    where: { tenantId: c.tenantId, allocationId: a.id, state: "Pending" },
    data: { state: "Cancelled" },
  });
}
export async function release(c: Context, doc: Doc) {
  for (const l of doc.line_document)
    for (const a of l.allocation_line) await releaseAllocation(c, a);
}
export const docId = z.strictObject({ id: uid });
command(
  "opening",
  z.strictObject({ binId: uid, productId: uid, quantity: qty, ...lotFields }),
  async (c, data) => {
    permit(c, "Manager", "Inventory", "Storekeeper");
    const b = await bucket(c, data.binId, data.productId, "Available", data);
    return postStock(c, b.id, { action: "Opening", delta: data.quantity });
  },
);
command(
  "adjust",
  z.strictObject({
    balanceId: uid,
    delta: z.number().int().min(-100000000).max(100000000),
    reason: title,
  }),
  async (c, { balanceId, delta, reason }) => {
    permit(c, "Manager", "Inventory");
    const b = await balance(c, balanceId);
    check(b.status === "Available", "Only normal stock may be adjusted");
    return postStock(c, b.id, { action: "Adjustment", delta, reason });
  },
);
command(
  "reverse",
  z.strictObject({ movementId: uid, reason: title }),
  async (c, { movementId, reason }) => {
    permit(c, "Manager", "Inventory");
    const { tenantId, t } = c;
    const m = found(
      await t.movement.findFirst({
        where: {
          tenantId,
          id: movementId,
          action: { in: ["Opening", "Adjustment"] },
        },
      }),
    );
    await balance(c, m.balanceId);
    conflict(
      !(await t.audit.findFirst({
        where: {
          tenantId,
          action: "reverse",
          details: { path: ["movementId"], equals: movementId },
        },
      })),
      "This movement was already reversed",
    );
    return postStock(c, m.balanceId, {
      action: "Reversal",
      delta: -m.delta,
      reason: movementId + " · " + reason,
    });
  },
);
command(
  "counts",
  z.strictObject({ balanceId: uid, quantity: count, reason: title }),
  async (c, { balanceId, quantity, reason }) => {
    permit(c, "Manager", "Inventory", "Storekeeper");
    const b = await balance(c, balanceId);
    check(b.status === "Available", "Only available bins can be counted");
    return createDoc(
      c,
      "Count",
      "Pending",
      b.bin.warehouseId,
      [
        {
          productId: b.productId,
          quantity,
          sourceId: b.id,
          baseline: b.physical,
        },
      ],
      { note: reason },
    );
  },
);
command("confirm-count", docId, async (c, { id }) => {
  permit(c, "Manager", "Inventory");
  const doc = await document(c, id, ["Count"], ["Pending"]);
  const line = doc.line_document[0],
    b = await balance(c, found(line.sourceId));
  conflict(b.physical === line.baseline, "Stock changed. Recount required.");
  if (line.requested !== b.physical)
    await postStock(c, b.id, {
      action: "Count",
      delta: line.requested - b.physical,
      lineId: line.id,
      reason: doc.note,
    });
  return setStatus(c, "Completed");
});
command(
  "transfers",
  z.strictObject({ balanceId: uid, targetId: uid, quantity: qty }),
  async (c, { balanceId, targetId, quantity }) => {
    permit(c, "Manager", "Inventory", "Storekeeper");
    const b = await balance(c, balanceId),
      dest = await getBin(c, targetId);
    check(
      usable(b) && compatible(dest, b.product) && dest.id !== b.binId,
      "Invalid transfer",
    );
    return createDoc(
      c,
      "Transfer",
      "Pending",
      b.bin.warehouseId,
      [{ productId: b.productId, quantity, sourceId: b.id, targetId }],
      { destinationId: dest.warehouseId },
    );
  },
);
command("approve-transfer", docId, async (c, { id }) => {
  permit(c, "Manager", "Inventory");
  const doc = await document(c, id, ["Transfer", "Replenishment"], ["Pending"]);
  for (const l of doc.line_document)
    await reserve(c, l, doc.warehouseId, l.requested, found(l.sourceId));
  return setStatus(c, "Reserved");
});
command("send-transfer", docId, async (c, { id }) => {
  permit(c, "Manager", "Inventory", "Storekeeper");
  const doc = await document(
    c,
    id,
    ["Transfer", "Replenishment"],
    ["Reserved"],
  );
  for (const l of doc.line_document) {
    const b = await balance(c, found(l.sourceId));
    check(usable(b), "Source expired");
    await move(
      c,
      b,
      b.binId,
      "Transit",
      l.approved,
      "Transfer out",
      l.id,
      l.approved,
    );
    await c.t.allocation.update({
      where: { tenantId: c.tenantId, id: l.allocation_line[0].id },
      data: { issued: l.approved, reserved: 0 },
    });
  }
  return setStatus(c, "In transit");
});
command(
  "receive-transfer",
  docId.extend({ quantity: qty }),
  async (c, { id, quantity }) => {
    permit(c, "Manager", "Inventory", "Storekeeper");
    const doc = await document(
      c,
      id,
      ["Transfer", "Replenishment"],
      ["In transit"],
    );
    const l = doc.line_document[0],
      b = await balance(c, found(l.sourceId));
    check(quantity <= l.approved - l.received, "Exceeds in-transit quantity");
    const transit = await bucket(c, b.binId, l.productId, "Transit", b);
    await move(
      c,
      transit,
      found(l.targetId),
      "Available",
      quantity,
      "Transfer in",
      l.id,
    );
    await c.t.line.update({
      where: { tenantId: c.tenantId, id: l.id },
      data: { received: { increment: quantity } },
    });
    return setStatus(
      c,
      l.received + quantity === l.approved ? "Completed" : "In transit",
    );
  },
);
command("cancel", docId, async (c, { id }) => {
  permit(
    c,
    "Manager",
    "Inventory",
    "Storekeeper",
    "Employee",
    "Dispatch",
    "Purchase",
  );
  const doc = await document(
    c,
    id,
    ["Transfer", "Replenishment", "Count", "Material", "Sale", "Purchase"],
    [
      "Pending",
      "Reserved",
      "Partial",
      "Ordered",
      "Arrived",
      "Picked",
      "Packed",
      "Review",
    ],
  );
  if (c.user.role === "Employee") allow(doc.type === "Material");
  if (!["Admin", "Manager", "Employee"].includes(c.user.role))
    allow(
      (
        {
          Purchase: ["Purchase"],
          Dispatch: ["Sale"],
          Inventory: ["Count", "Transfer", "Replenishment"],
          Storekeeper: ["Material", "Transfer", "Replenishment"],
        } as Record<string, string[]>
      )[c.user.role]?.includes(doc.type),
    );
  await release(c, doc);
  return setStatus(c, "Cancelled");
});
export async function reconcile(c: Context) {
  permit(c, "Auditor", "Manager", "Inventory");
  const { t, tenantId, sites } = c;
  const rows = await t.balance.findMany({
    where: { tenantId, bin: { warehouseId: { in: sites } } },
    include: { movement_balance: true, allocation_balance: true },
  });
  const errors = rows.filter(
    (b) =>
      b.physical !== b.movement_balance.reduce((s, m) => s + m.delta, 0) ||
      b.reserved !== b.movement_balance.reduce((s, m) => s + m.hold, 0) ||
      b.reserved !== b.allocation_balance.reduce((s, a) => s + a.reserved, 0),
  );
  return { checked: rows.length, discrepancies: errors.map((b) => b.id) };
}
