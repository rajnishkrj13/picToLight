import { useState, useRef } from "react";
import { Plus, Trash2, LoaderCircle } from "lucide-react";
import {
  useUI,
  Row,
  find,
  scoped,
  available,
  api,
  ScanInput,
  Popup,
} from "./shared";
import Papa from "papaparse";
type Field = {
  name: string;
  label: string;
  type?: string;
  options?: Row[];
  optional?: boolean;
  initial?: any;
};
const f = (
  name: string,
  label: string,
  type = "text",
  optional = false,
  initial?: any,
): Field => ({ name, label, type, optional, initial });
const select = (
  name: string,
  label: string,
  options: (string | Row)[],
  optional = false,
  initial?: any,
): Field => ({
  name,
  label,
  options: options.map((v) => (typeof v === "string" ? { name: v, id: v } : v)),
  optional,
  initial,
});
const numeric = (name: string, label: string, n?: number) =>
  f(name, label, "number", false, n);
const yes = (name: string, label: string, initial = false) =>
  f(name, label, "checkbox", false, initial);
const scan = (name: string, label: string) => f(name, label, "scan");
const roles = [
  "Admin",
  "Manager",
  "Storekeeper",
  "Inventory",
  "Purchase",
  "Dispatch",
  "Employee",
  "Auditor",
  "Integration",
];
function FieldView({
  field: x,
  value,
  onChange,
}: {
  field: Field;
  value: any;
  onChange: (v: any) => void;
}) {
  const val = value ?? x.initial ?? "";
  if (x.type === "checkbox")
    return (
      <label className="tick">
        <input
          type="checkbox"
          checked={!!val}
          onChange={(e) => onChange(e.target.checked)}
        />
        {x.label}
      </label>
    );
  if (x.type === "sites")
    return (
      <fieldset className="span">
        <legend>{x.label}</legend>
        {x.options?.map((w) => (
          <label key={w.id} className="tick">
            <input
              type="checkbox"
              checked={(val || []).includes(w.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...val, w.id]
                    : val.filter((v: string) => v !== w.id),
                )
              }
            />
            {w.name}
          </label>
        ))}
      </fieldset>
    );
  return (
    <label className={x.type === "scan" ? "span" : ""}>
      {x.label}
      {x.optional ? " (optional)" : ""}
      {x.options ? (
        <select
          value={val}
          required={!x.optional}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Select…</option>
          {x.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name || o.code}
            </option>
          ))}
        </select>
      ) : x.type === "scan" ? (
        <ScanInput value={val} onChange={onChange} />
      ) : (
        <input
          type={x.type}
          value={val}
          autoComplete={x.type === "password" ? "new-password" : "off"}
          required={!x.optional}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}
function fieldsData(fields: Field[], values: Row) {
  const data: Row = {};
  for (const x of fields) {
    const v = values[x.name] ?? x.initial;
    if (x.optional && (v === undefined || v === "")) continue;
    data[x.name] =
      x.type === "number" ? Number(v) : typeof v === "string" ? v.trim() : v;
  }
  return data;
}
function choices(list: Row[], label: (r: Row) => string) {
  return list.map((r) => ({ id: r.id, name: label(r) }));
}
export function ActionForm({ popup }: { popup: Popup }) {
  const { s, scope, show, toast, refresh } = useUI();
  const { action = "", data: defaults = {}, returnTo } = popup;
  const [values, set] = useState<Row>(defaults),
    [lines, change] = useState<Row[]>([{ quantity: 1 }]);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [imports, upload] = useState<Row[]>([]);
  const prev = useRef({ json: "", key: crypto.randomUUID() });
  const doc = find(s.documents, defaults.id);
  const wh =
    values.warehouseId || doc.warehouseId || scope || s.warehouses[0]?.id;
  const bins = choices(
    s.bins,
    (b) => find(s.warehouses, b.warehouseId).code + " / " + b.code,
  );
  const locals = bins.filter((b) => find(s.bins, b.id).warehouseId === wh);
  const products = choices(s.products, (p) => p.sku + " · " + p.name);
  const src = choices(
    s.balances.filter(
      (b) =>
        b.status === "Available" &&
        (!scope || find(s.bins, b.binId).warehouseId === scope),
    ),
    (b) =>
      [
        find(s.products, b.productId).name,
        find(bins, b.binId).name,
        b.batch,
        b.serial,
        available(b) + " free",
      ]
        .filter(Boolean)
        .join(" · "),
  );
  const named = [f("name", "Name"), f("code", "Code")];
  const product = select("productId", "Product", products);
  const cat = select("categoryId", "Category", s.categories);
  const bin = select("binId", "Bin", bins);
  const local = select("binId", "Receiving bin", locals);
  const balance = select("balanceId", "Stock position", src);
  const warehouse = select("warehouseId", "Warehouse", s.warehouses, false, wh);
  const quantity = numeric("quantity", "Quantity", defaults.quantity ?? 1);
  const reason = f("reason", "Reason");
  const lots = [
    f("batch", "Batch", "text", true),
    f("serial", "Serial", "text", true),
    f("expiry", "Expiry", "date", true),
  ];
  const productScan = scan("product", "Product barcode or tracked lot QR");
  const priority = select(
    "priority",
    "Priority",
    ["Normal", "High", "Urgent"],
    false,
    "Normal",
  );
  const ref = f("reference", "Reference", "text", true);
  const party = (kind: string) =>
    select(
      "partyId",
      kind,
      s.parties.filter((p) => p.kind === kind),
    );
  const access: Field[] = [
    select("role", "Role", roles),
    {
      ...select("sites", "Warehouse access", s.warehouses, false, []),
      type: "sites",
    },
  ];
  const setts = s.tenant.settings;
  const groups: Record<string, Field[]> = {
    companies: named,
    branches: [...named, select("companyId", "Company", s.companies)],
    warehouses: [...named, select("branchId", "Branch", s.branches)],
    users: [
      f("name", "Full name"),
      f("login", "Login"),
      f("password", "Password (12+ characters)", "password"),
      f("department", "Department", "text", true),
      f("costCentre", "Cost centre", "text", true),
      ...access,
    ],
    access: [yes("active", "Active"), ...access],
    categories: [
      f("name", "Category name"),
      select("parentId", "Parent category", s.categories, true),
    ],
    bins: [
      warehouse,
      f("code", "Bin code"),
      f("zone", "Zone"),
      ...["Aisle", "Rack", "Shelf", "Position"].map((v) =>
        f(v.toLowerCase(), v, "text", true),
      ),
      select(
        "kind",
        "Location type",
        [
          "Picking",
          "Reserve",
          "Bulk",
          "Inspection",
          "Returns",
          "Quarantine",
          "Damaged",
        ],
        false,
        "Picking",
      ),
      numeric("capacity", "Capacity", 1000),
      numeric("priority", "Priority", 1),
      { ...cat, optional: true },
      yes("restricted", "Block placement"),
    ],
    products: [
      f("name", "Product name"),
      { ...cat },
      f("sku", "SKU", "text", true),
      f("barcode", "Barcode", "text", true),
      f("unit", "Base unit", "text", false, "pcs"),
      select(
        "kind",
        "Product type",
        ["Consumable", "Reusable", "Controlled", "Goods"],
        false,
        "Consumable",
      ),
      numeric("minimum", "Minimum stock", 0),
      numeric("maximum", "Maximum (0 for none)", 0),
      select(
        "tracking",
        "Tracking",
        ["NONE", "SERIAL", "BATCH"],
        false,
        "NONE",
      ),
      select("policy", "Allocation", ["FIFO", "FEFO"], false, "FIFO"),
      f("brand", "Brand", "text", true),
      f("hsn", "HSN", "text", true),
    ],
    parties: [
      f("name", "Party name"),
      select("kind", "Type", ["Supplier", "Customer"]),
    ],
    opening: [product, bin, quantity, ...lots],
    reverse: [reason],
    adjust: [balance, numeric("delta", "Signed change"), reason],
    counts: [balance, numeric("quantity", "Counted quantity"), reason],
    transfers: [balance, select("targetId", "Destination bin", bins), quantity],
    purchases: [
      warehouse,
      party("Supplier"),
      ref,
      f("due", "Expected delivery", "date", true),
    ],
    sales: [warehouse, party("Customer"), ref, priority],
    requests: [
      warehouse,
      select(
        "employeeId",
        "Employee",
        s.users.filter(
          (u) =>
            u.active &&
            !["Integration", "Auditor"].includes(u.role) &&
            (u.role === "Admin" ||
              u.grant_user.some((g: Row) => g.warehouseId === wh)),
        ),
        false,
        s.user.id,
      ),
      f("note", "Purpose"),
      ref,
      priority,
      f("due", "Expected return", "date", true),
    ],
    arrival: [
      f("vehicle", "Vehicle or carrier"),
      f("invoice", "Supplier invoice"),
    ],
    receive: [
      local,
      quantity,
      ...lots,
      yes("finish", "Close receiving, including shortages"),
    ],
    inspect: [
      numeric("accepted", "Accepted"),
      numeric("rejected", "Rejected", 0),
    ],
    putaway: [
      { ...local, optional: true, label: "Destination, blank for automatic" },
      quantity,
    ],
    pick: [scan("bin", "Bin QR"), productScan, quantity],
    pack: [f("carton", "Carton or pallet"), quantity],
    dispatch: [f("tracking", "Tracking or delivery reference")],
    issue: [
      ...(values.method === "QR" ? [scan("bin", "Bin QR"), productScan] : []),
      quantity,
      ...(!returnTo
        ? [yes("close", "Close request and release all unused reservations")]
        : []),
    ],
    "short-pick": [reason],
    light: [quantity],
    return: [local, productScan, quantity],
    "inspect-return": [
      local,
      select("condition", "Condition", ["Good", "Repair", "Damaged"]),
    ],
    "receive-transfer": [quantity],
    reject: [reason],
    devices: [
      f("name", "Controller name"),
      bin,
      f("secret", "Device secret (24+ characters)", "password"),
    ],
    connections: [
      f("name", "Connection name"),
      f("profile", "Provisioned profile"),
      f("company", "ERP company code"),
    ],
    "verify-delivery": [f("reference", "External document reference")],
    settings: [
      f("skuPrefix", "SKU prefix", "text", false, setts.skuPrefix || "SKU"),
      numeric("reservationHours", "Hold hours", setts.reservationHours || 24),
      numeric("autoLimit", "Auto-approval limit", setts.autoLimit || 0),
    ],
  };
  const fields = groups[action] || [];
  const multi = ["requests", "purchases", "sales"].includes(action);
  const approval = action === "approve";
  const lineFields = approval ? [] : [product, quantity];
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    fail("");
    wait(true);
    try {
      const data = { ...defaults, ...fieldsData(fields, values) };
      if (multi) data.lines = lines.map((l) => fieldsData(lineFields, l));
      if (approval)
        data.lines = doc.line_document.map((l: Row) => ({
          lineId: l.id,
          quantity: Number(values[l.id] ?? l.requested),
          balanceId: values["bin" + l.id] || undefined,
        }));
      if (action === "products") {
        data.attributes = { brand: data.brand, hsn: data.hsn };
        delete data.brand;
        delete data.hsn;
      }
      if (action === "connections") {
        data.mapping = { company: data.company };
        delete data.company;
      }
      if (action === "import") data.products = imports;
      const json = JSON.stringify(data);
      if (prev.current.json !== json)
        prev.current = { json, key: crypto.randomUUID() };
      const result = await api(action, data, prev.current.key);
      await refresh();
      if (returnTo) show(returnTo);
      else if (
        doc.id &&
        ["light", "stop-light", "issue", "short-pick"].includes(action)
      ) {
        show({ kind: "doc", title: doc.number, item: doc });
      } else show();
      toast(
        result.number
          ? "Saved " + result.number
          : action === "devices"
            ? "Device registered · " + result.id
            : "Saved successfully",
      );
    } catch (e: any) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  async function readFile(file: File) {
    upload([]);
    fail("");
    try {
      if (file.size > 1024 * 1024) throw Error("Use a file smaller than 1 MB.");
      let rows: Row[];
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const { Workbook } = await import("exceljs");
        const book = await new Workbook().xlsx.load(await file.arrayBuffer());
        const sheet = book.worksheets[0];
        const headers = (sheet.getRow(1).values as any[]).slice(1);
        rows = sheet
          .getSheetValues()
          .slice(2)
          .filter(Boolean)
          .map((r: any) =>
            Object.fromEntries(headers.map((key, i) => [key, r[i + 1]])),
          );
      } else {
        const parsed = Papa.parse<Row>(await file.text(), {
          header: true,
          skipEmptyLines: "greedy",
        });
        if (parsed.errors.length) throw Error(parsed.errors[0].message);
        rows = parsed.data;
      }
      if (!rows.length || rows.length > 200)
        throw Error("Select 1–200 products.");
      upload(
        rows.map((r, i) => {
          const category = s.categories.find((c) => c.name === r.category);
          if (!category || !r.name || !r.unit)
            throw Error("Check category, name and unit at row " + (i + 2));
          return {
            name: r.name,
            sku: r.sku || undefined,
            unit: r.unit,
            categoryId: category.id,
            minimum: Number(r.minimum || 0),
          };
        }),
      );
    } catch (e: any) {
      fail(e.message);
    }
  }
  return (
    <form className="body" onSubmit={submit}>
      {!!doc.number && (
        <div className="hint">
          {doc.number} · {doc.type} · {doc.status}
        </div>
      )}
      {action === "short-pick" && (
        <p>
          Issue any quantity you collected first. This releases the remaining
          reservation for this stop only. Stock on hand stays the same.
        </p>
      )}
      {action === "import" && (
        <>
          <p>CSV or XLSX, up to 200 rows. Match category names exactly.</p>
          <code>name,sku,category,unit,minimum</code>
          <input
            required
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => {
              if (e.target.files?.length) readFile(e.target.files[0]);
            }}
          />
          <p>{imports.length} products ready for validation</p>
        </>
      )}
      {!fields.length && !approval && action !== "import" && (
        <p>Confirm this action to update the record and its history.</p>
      )}
      <div className="formgrid">
        {fields.map((x) => (
          <FieldView
            key={x.name}
            field={x}
            value={values[x.name]}
            onChange={(v) => set({ ...values, [x.name]: v })}
          />
        ))}
      </div>
      {multi && (
        <>
          <b>Items</b>
          {lines.map((l, i) => (
            <div key={i} className="linefields">
              {lineFields.map((x) => (
                <FieldView
                  key={x.name}
                  field={x}
                  value={l[x.name]}
                  onChange={(v) =>
                    change(
                      lines.map((r, n) =>
                        n === i ? { ...l, [x.name]: v } : r,
                      ),
                    )
                  }
                />
              ))}
              {lines.length > 1 && (
                <button
                  type="button"
                  className="icon"
                  title="Remove line"
                  onClick={() => change(lines.filter((_, n) => n !== i))}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="link"
            onClick={() => change([...lines, { quantity: 1 }])}
          >
            <Plus />
            Add item
          </button>
        </>
      )}
      {approval &&
        doc.line_document.map((l: Row) => (
          <div key={l.id} className="formgrid">
            <FieldView
              field={numeric(
                l.id,
                find(s.products, l.productId).name +
                  " · " +
                  l.requested +
                  " requested",
                l.requested,
              )}
              value={values[l.id]}
              onChange={(v) => set({ ...values, [l.id]: v })}
            />
            <FieldView
              field={select(
                "bin" + l.id,
                "Manual allocation",
                src.filter(
                  (b) =>
                    find(s.balances, b.id).productId === l.productId &&
                    locals.some((o) => o.id === find(s.balances, b.id).binId),
                ),
                true,
              )}
              value={values["bin" + l.id]}
              onChange={(v) => set({ ...values, ["bin" + l.id]: v })}
            />
          </div>
        ))}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      <div className="formfoot">
        <button
          type="button"
          className="secondary"
          onClick={() => show(returnTo)}
        >
          Cancel
        </button>
        <button
          disabled={busy || (action === "import" && !imports.length)}
          className="primary"
        >
          {busy ? <LoaderCircle className="animate-spin" /> : "Confirm"}
        </button>
      </div>
    </form>
  );
}
