import { z } from "zod";
import {
  Context,
  uid,
  title,
  qty,
  note,
  date,
  command,
  permit,
  found,
  allow,
  check,
  conflict,
  today,
  db,
  lock,
  updates,
} from "./core";
import {
  Doc,
  document,
  docId,
  balance,
  lines,
  createDoc,
  reserve,
  setStatus,
  release,
  releaseAllocation,
} from "./inventory";
import {
  settings,
  allocations,
  hold,
  unexpired,
  pickCheck,
  deduct,
} from "./outbound";
import { productById } from "./catalog";
export async function employee(c: Context, id: string, warehouseId: string) {
  const u = found(
    await c.t.user.findFirst({
      where: {
        id,
        tenantId: c.tenantId,
        active: true,
        OR: [{ role: "Admin" }, { grant_user: { some: { warehouseId } } }],
      },
    }),
  );
  allow(!["Auditor", "Integration"].includes(u.role));
  if (c.user.role === "Employee") allow(c.user.id === u.id);
  return u;
}
command(
  "requests",
  z.strictObject({
    warehouseId: uid,
    employeeId: uid,
    lines,
    note: title,
    reference: note,
    priority: z.enum(["Normal", "High", "Urgent"]).default("Normal"),
    due: date,
  }),
  async (c, { warehouseId, lines, ...opts }) => {
    permit(c, "Manager", "Employee", "Storekeeper");
    await employee(c, opts.employeeId, warehouseId);
    const doc = await createDoc(
      c,
      "Material",
      "Pending",
      warehouseId,
      lines,
      opts,
    );
    const { autoLimit } = await settings(c);
    let lowRisk = lines.reduce((n, l) => n + l.quantity, 0) <= autoLimit;
    for (const line of lines) {
      const p = await productById(c, line.productId);
      if (p.kind !== "Consumable") lowRisk = false;
      if (p.kind === "Reusable")
        check(opts.due >= today(), "Set an expected return date");
    }
    if (lowRisk) {
      for (const l of doc.line_document)
        await reserve(c, l, warehouseId, l.requested);
      await hold(c);
      return document(c, doc.id, ["Material"], ["Reserved"]);
    }
    return doc;
  },
);
command(
  "approve",
  docId.extend({
    lines: z
      .array(
        z.strictObject({
          lineId: uid,
          quantity: qty,
          balanceId: uid.optional(),
        }),
      )
      .min(1),
  }),
  async (c, { id, lines }) => {
    permit(c, "Manager", "Storekeeper");
    const d = await document(c, id, ["Material"], ["Pending", "Review"]);
    await employee(c, found(d.employeeId), d.warehouseId);
    check(lines.length === d.line_document.length, "Review each line");
    let controlled = false;
    for (const l of d.line_document) {
      const a = found(lines.find((i) => i.lineId === l.id));
      check(a.quantity <= l.requested, "Approval exceeds request");
      if ((await productById(c, l.productId)).kind === "Controlled")
        controlled = true;
    }
    if (controlled) {
      allow(c.user.id !== d.employeeId);
      if (d.status === "Pending")
        return setStatus(c, "Review", { meta: { reviewer: c.user.id, lines } });
      permit(c, "Manager");
      const meta = d.meta as any;
      allow(meta.reviewer !== c.user.id);
      check(
        JSON.stringify(
          lines.map((l) => [l.lineId, l.quantity, l.balanceId]),
        ) ===
          JSON.stringify(
            meta.lines.map((l: any) => [l.lineId, l.quantity, l.balanceId]),
          ),
        "Second approval must match the first",
      );
    }
    for (const l of d.line_document) {
      const a = found(lines.find((i) => i.lineId === l.id));
      await reserve(c, l, d.warehouseId, a.quantity, a.balanceId);
    }
    return hold(c);
  },
);
command(
  "reject",
  docId.extend({ reason: title }),
  async (c, { id, reason }) => {
    permit(c, "Manager", "Storekeeper");
    await document(c, id, ["Material"], ["Pending", "Review"]);
    return setStatus(c, "Rejected", { meta: { reason } });
  },
);
export const issueBody = docId.extend({
  allocationId: uid,
  method: z.enum(["Manual", "QR"]),
  quantity: qty,
  bin: title.optional(),
  product: title.optional(),
  close: z.boolean().default(false),
});
async function requireUnlit(c: Context, allocationId: string) {
  const pending = await c.t.command.findFirst({
    where: {
      tenantId: c.tenantId,
      allocationId,
      state: "Pending",
      expires: { gt: new Date() },
    },
  });
  conflict(!pending, "Stop the active light first");
}
export async function issue(
  c: Context,
  data: z.output<typeof issueBody>,
  hardware = false,
) {
  const { id, allocationId, quantity, method, bin, product, close } = data;
  permit(c, "Manager", "Storekeeper", "Employee");
  const d = await document(c, id, ["Material"], ["Reserved", "Partial"]);
  unexpired(d);
  const user = await employee(c, found(d.employeeId), d.warehouseId);
  const a = found(allocations(d).find((v) => v.id === allocationId));
  const b = await balance(c, a.balanceId);
  if (hardware) allow(user.id === c.user.id);
  else {
    await requireUnlit(c, allocationId);
    if (method === "Manual") permit(c, "Manager", "Storekeeper");
    else await pickCheck(c, a, bin || "", product || "", quantity);
  }
  const movement = await deduct(
    c,
    a,
    quantity,
    "Material issue",
    hardware ? "Light" : method,
  );
  if (b.product.kind === "Reusable") {
    check(!!d.due && !!b.serial, "Expected return and serial required");
    await c.t.custody.create({
      data: {
        tenantId: c.tenantId,
        employeeId: user.id,
        allocationId,
        due: d.due,
      },
    });
  }
  const updated = await document(c, id, ["Material"], ["Reserved", "Partial"]);
  if (close) await release(c, updated);
  const complete = close || allocations(updated).every((i) => !i.reserved);
  await setStatus(c, complete ? "Completed" : "Partial");
  return {
    movement,
    employeeId: user.id,
    productId: b.productId,
    binId: b.binId,
    quantity,
  };
}
command("issue", issueBody, (c, data) => issue(c, data));
command(
  "short-pick",
  docId.extend({ allocationId: uid, reason: title }),
  async (c, { id, allocationId, reason }) => {
    permit(c, "Manager", "Storekeeper", "Employee");
    const d = await document(c, id, ["Material"], ["Reserved", "Partial"]);
    unexpired(d);
    await employee(c, found(d.employeeId), d.warehouseId);
    const pending = allocations(d).filter((a) => a.reserved > 0);
    const a = found(pending.find((a) => a.id === allocationId));
    await requireUnlit(c, a.id);
    await releaseAllocation(c, a, reason);
    return setStatus(c, pending.length === 1 ? "Completed" : "Partial");
  },
);
export async function expire() {
  const docs = await db.document.findMany({
    where: {
      status: { in: ["Reserved", "Partial", "Picked", "Packed"] },
      expires: { lte: new Date() },
    },
    take: 100,
  });
  for (const d of docs) {
    await db.$transaction(async (t) => {
      const { tenantId } = d;
      await lock(t, tenantId);
      const user = await t.user.findFirstOrThrow({
        where: { tenantId, id: d.creatorId },
      });
      const c: Context = {
        t,
        tenantId,
        user,
        sessionId: "",
        sites: [d.warehouseId],
        key: "expire-" + d.id,
      };
      const current = await t.document.findFirst({
        where: {
          tenantId,
          id: d.id,
          status: d.status,
          expires: { lte: new Date() },
        },
      });
      if (!current) return;
      const doc = await document(c, d.id, ["Sale", "Material"], [d.status]);
      await release(c, doc);
      await setStatus(c, "Expired");
      await t.audit.create({
        data: {
          tenantId,
          documentId: d.id,
          warehouseId: d.warehouseId,
          actorId: user.id,
          action: "System expiry",
          key: c.key,
          digest: "",
          result: {},
        },
      });
    });
    updates.dispatchEvent(new Event(d.tenantId));
  }
}
