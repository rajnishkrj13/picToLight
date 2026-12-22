import { z } from "zod";
import {
  Context,
  uid,
  title,
  qty,
  command,
  permit,
  found,
  conflict,
  check,
} from "./core";
import { order, createOrder, replenish } from "./inbound";
import {
  Doc,
  document,
  docId,
  balance,
  postStock,
  bucket,
  move,
  usable,
  compatible,
  reserve,
  setStatus,
} from "./inventory";
import { getBin } from "./catalog";
export const allocations = (d: Doc) =>
  d.line_document.flatMap((l) => l.allocation_line);
export async function settings(c: Context) {
  const s = (await c.t.tenant.findUniqueOrThrow({ where: { id: c.tenantId } }))
    .settings as any;
  return { autoLimit: 0, reservationHours: 24, ...s };
}
export async function hold(c: Context) {
  const { reservationHours } = await settings(c);
  return setStatus(c, "Reserved", {
    expires: new Date(Date.now() + 3600000 * reservationHours),
  });
}
export function unexpired(d: Doc) {
  conflict(!d.expires || d.expires > new Date(), "Reservation expired");
}
export async function pickCheck(
  c: Context,
  a: ReturnType<typeof allocations>[number],
  bin: string,
  product: string,
  quantity: number,
) {
  const b = await balance(c, a.balanceId);
  check(b.bin.id === bin, "Wrong bin QR");
  check(
    b.serial || b.batch
      ? product === b.id
      : [b.productId, b.product.sku, b.product.barcode].includes(product),
    "Wrong product or lot. Tracked goods require the lot QR.",
  );
  check(quantity <= a.reserved, "Quantity exceeds reservation");
}
export async function deduct(
  c: Context,
  a: ReturnType<typeof allocations>[number],
  quantity: number,
  action: string,
  method: string,
) {
  const b = await balance(c, a.balanceId);
  check(
    usable(b) && compatible(b.bin, b.product) && b.product.active,
    "Stock is unavailable",
  );
  check(quantity > 0 && quantity <= a.reserved, "Invalid issue quantity");
  const m = await postStock(c, b.id, {
    action,
    method,
    lineId: a.lineId,
    allocationId: a.id,
    delta: -quantity,
    hold: -quantity,
  });
  await c.t.allocation.update({
    where: { tenantId: c.tenantId, id: a.id },
    data: {
      reserved: { decrement: quantity },
      issued: { increment: quantity },
    },
  });
  await c.t.line.update({
    where: { tenantId: c.tenantId, id: a.lineId },
    data: { processed: { increment: quantity } },
  });
  await replenish(c, b.id);
  return m;
}
command("sales", order, async (c, data) => {
  permit(c, "Manager", "Dispatch");
  const d = await createOrder(c, "Sale", data);
  for (const l of d.line_document)
    await reserve(c, l, d.warehouseId, l.requested);
  await hold(c);
  return document(c, d.id, ["Sale"], ["Reserved"]);
});
command(
  "pick",
  docId.extend({
    allocationId: uid,
    bin: title,
    product: title,
    quantity: qty,
  }),
  async (c, { id, allocationId, bin, product, quantity }) => {
    permit(c, "Manager", "Dispatch", "Storekeeper");
    const d = await document(c, id, ["Sale"], ["Reserved"]);
    unexpired(d);
    const list = allocations(d),
      a = found(list.find((i) => i.id === allocationId));
    await pickCheck(c, a, bin, product, quantity);
    check(a.reserved === quantity, "Resolve short picks before confirming");
    const picks: string[] = (d.meta as any).picks || [];
    conflict(!picks.includes(a.id), "Already picked");
    picks.push(a.id);
    return setStatus(c, picks.length === list.length ? "Picked" : "Reserved", {
      meta: { picks },
    });
  },
);
command(
  "pack",
  docId.extend({ carton: title, quantity: qty }),
  async (c, { id, carton, quantity }) => {
    permit(c, "Manager", "Dispatch", "Storekeeper");
    const d = await document(c, id, ["Sale"], ["Picked"]);
    unexpired(d);
    check(
      quantity === allocations(d).reduce((s, a) => s + a.reserved, 0),
      "Packed quantity mismatch",
    );
    return setStatus(c, "Packed", { meta: { ...(d.meta as object), carton } });
  },
);
command(
  "dispatch",
  docId.extend({ tracking: title }),
  async (c, { id, tracking }) => {
    permit(c, "Manager", "Dispatch");
    const d = await document(c, id, ["Sale"], ["Packed"]);
    unexpired(d);
    const movements = [];
    for (const a of allocations(d))
      movements.push(await deduct(c, a, a.reserved, "Dispatch", "Scan"));
    await setStatus(c, "Dispatched", {
      meta: { ...(d.meta as object), tracking },
    });
    return { tracking, movements };
  },
);
command(
  "return",
  docId.extend({
    allocationId: uid,
    quantity: qty,
    binId: uid,
    product: title,
  }),
  async (c, { id, allocationId, quantity, binId, product }) => {
    permit(c, "Manager", "Storekeeper", "Dispatch", "Employee");
    const d = await document(
      c,
      id,
      ["Sale", "Material"],
      ["Dispatched", "Completed", "Partial", "Cancelled", "Expired"],
    );
    if (d.type === "Material") permit(c, "Manager", "Storekeeper", "Employee");
    const a = found(allocations(d).find((v) => v.id === allocationId));
    const b = await balance(c, a.balanceId);
    check(
      [
        b.id,
        ...(!b.serial && !b.batch
          ? [b.productId, b.product.barcode, b.product.sku]
          : []),
      ].includes(product),
      "Wrong item or serial",
    );
    check(
      (await getBin(c, binId)).warehouseId === d.warehouseId,
      "Wrong return warehouse",
    );
    check(quantity <= a.issued - a.returned, "Exceeds outstanding quantity");
    const target = await bucket(c, binId, b.productId, "Returns", b);
    const m = await postStock(c, target.id, {
      action: "Return",
      delta: quantity,
      lineId: a.lineId,
      allocationId,
    });
    await c.t.allocation.update({
      where: { id: a.id, tenantId: c.tenantId },
      data: { returned: { increment: quantity } },
    });
    await c.t.line.update({
      where: { id: a.lineId, tenantId: c.tenantId },
      data: { returned: { increment: quantity } },
    });
    return m;
  },
);
command(
  "inspect-return",
  docId.extend({
    movementId: uid,
    condition: z.enum(["Good", "Damaged", "Repair"]),
    binId: uid,
  }),
  async (c, { id, movementId, condition, binId }) => {
    permit(c, "Manager", "Storekeeper", "Inventory");
    const { t, tenantId } = c;
    const doc = await document(
      c,
      id,
      ["Sale", "Material"],
      ["Dispatched", "Completed", "Partial", "Cancelled", "Expired"],
    );
    const m = found(
      await t.movement.findFirst({
        where: {
          id: movementId,
          tenantId,
          action: "Return",
          line: { documentId: id },
        },
      }),
    );
    conflict(
      !(await t.audit.findFirst({
        where: {
          tenantId,
          action: "inspect-return",
          details: { path: ["movementId"], equals: movementId },
        },
      })),
      "Already inspected",
    );
    check(
      (await getBin(c, binId)).warehouseId === doc.warehouseId,
      "Wrong destination",
    );
    const b = await balance(c, m.balanceId);
    const entry = await move(
      c,
      b,
      binId,
      condition === "Good" ? "Available" : "Damaged",
      m.delta,
      "Inspection",
      found(m.lineId),
    );
    await t.custody.updateMany({
      where: { tenantId, allocationId: found(m.allocationId) },
      data: { condition, returnedAt: new Date() },
    });
    return entry;
  },
);
