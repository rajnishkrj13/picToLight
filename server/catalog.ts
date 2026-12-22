import { z } from "zod";
import {
  uid,
  code,
  title,
  count,
  qty,
  command,
  permit,
  Context,
  found,
  check,
  site,
  allow,
} from "./core";
export const productById = async ({ t, tenantId }: Context, id: string) =>
  found(await t.product.findFirst({ where: { tenantId, id, active: true } }));
export async function getBin(c: Context, id: string) {
  const b = found(
    await c.t.bin.findFirst({ where: { tenantId: c.tenantId, id } }),
  );
  site(c, b.warehouseId);
  return b;
}
command(
  "categories",
  z.strictObject({ name: title, parentId: uid.optional() }),
  async (c, data) => {
    permit(c, "Manager", "Inventory");
    return c.t.category.create({ data: { tenantId: c.tenantId, ...data } });
  },
);
command(
  "bins",
  z.strictObject({
    warehouseId: uid,
    code,
    zone: title,
    aisle: title.optional(),
    rack: title.optional(),
    shelf: title.optional(),
    position: title.optional(),
    kind: z
      .enum([
        "Picking",
        "Reserve",
        "Bulk",
        "Inspection",
        "Returns",
        "Quarantine",
        "Damaged",
      ])
      .default("Picking"),
    capacity: qty,
    priority: qty.default(1),
    categoryId: uid.optional(),
    restricted: z.boolean().default(false),
  }),
  async (c, data) => {
    permit(c, "Manager", "Inventory");
    site(c, data.warehouseId);
    return c.t.bin.create({ data: { tenantId: c.tenantId, ...data } });
  },
);
const productSchema = z.strictObject({
  name: title,
  sku: code.optional(),
  unit: title,
  barcode: code.optional(),
  minimum: count.default(0),
  maximum: count.default(0),
  categoryId: uid,
  kind: z
    .enum(["Consumable", "Reusable", "Controlled", "Goods"])
    .default("Consumable"),
  tracking: z.enum(["NONE", "BATCH", "SERIAL"]).default("NONE"),
  policy: z.enum(["FIFO", "FEFO"]).default("FIFO"),
  attributes: z.record(title, title).default({}),
});
async function addProduct(c: Context, input: z.output<typeof productSchema>) {
  permit(c, "Manager", "Inventory");
  const { t, tenantId } = c;
  check(
    !input.maximum || input.maximum >= input.minimum,
    "Maximum must cover minimum",
  );
  check(
    input.kind !== "Reusable" || input.tracking === "SERIAL",
    "Reusable tools require serial tracking",
  );
  const settings = (
    await t.tenant.findUniqueOrThrow({ where: { id: tenantId } })
  ).settings as any;
  let sku = input.sku;
  if (!sku) {
    let i = await t.product.count({ where: { tenantId } });
    do {
      sku = (settings.skuPrefix || "SKU") + "-" + String(++i).padStart(5, "0");
    } while (await t.product.findFirst({ where: { tenantId, sku } }));
  }
  const barcode = input.barcode || sku;
  check(
    !z.string().uuid().safeParse(barcode).success,
    "Barcode cannot be a QR identifier",
  );
  const cross = await t.product.findFirst({
    where: { tenantId, OR: [{ sku: barcode }, { barcode: sku }] },
  });
  check(!cross, "SKU or barcode already assigned");
  return t.product.create({ data: { tenantId, ...input, sku, barcode } });
}
command("products", productSchema, addProduct);
command(
  "import",
  z.strictObject({ products: z.array(productSchema).min(1).max(200) }),
  async (c, { products }) => {
    const rows = [];
    for (const item of products) rows.push(await addProduct(c, item));
    return { rows };
  },
);
command(
  "parties",
  z.strictObject({ kind: z.enum(["Supplier", "Customer"]), name: title }),
  async (c, data) => {
    permit(c, "Manager", "Purchase", "Dispatch");
    return c.t.party.create({ data: { tenantId: c.tenantId, ...data } });
  },
);
export async function scan(c: Context, raw: string) {
  const { t, tenantId, sites } = c;
  const text = title.parse(raw);
  const uuid = uid.safeParse(text);
  if (uuid.success) {
    const id = uuid.data;
    const bin = await t.bin.findFirst({
      where: { tenantId, id, warehouseId: { in: sites } },
    });
    if (bin) return { type: "Bin", record: bin };
    const document = await t.document.findFirst({
      where: {
        tenantId,
        id,
        warehouseId: { in: sites },
        OR: [{ destinationId: null }, { destinationId: { in: sites } }],
        ...(c.user.role === "Employee" && { employeeId: c.user.id }),
      },
    });
    if (document) return { type: "Document", record: document };
    const balance = await t.balance.findFirst({
      where: { tenantId, id, bin: { warehouseId: { in: sites } } },
    });
    if (balance) return { type: "Lot", record: balance };
  }
  allow(sites.length > 0 || c.user.role === "Admin");
  const search = text.toUpperCase();
  const record = found(
    await t.product.findFirst({
      where: {
        tenantId,
        ...(uuid.success
          ? { id: uuid.data }
          : { OR: [{ sku: search }, { barcode: search }] }),
      },
    }),
  );
  return { type: "Product", record };
}
