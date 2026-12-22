import { useState } from "react";
import {
  Plus,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  FileUp,
  ShieldCheck,
  ArrowRight,
  Check,
} from "lucide-react";
import {
  Row,
  useUI,
  find,
  stamp,
  sum,
  num,
  scoped,
  Status,
  api,
  available,
  statusDone,
  today,
  Menu,
} from "./shared";
import { Quick } from "./Dashboard";
import { pickFailure } from "./PickProgress";
import Papa from "papaparse";

type Action = [string, string];
type Config = {
  columns: string[];
  rows: Row[];
  actions?: Action[];
  open?: (r: Row) => void;
  labels?: boolean;
  more?: (r: Row) => React.ReactNode;
  desc?: string;
};
const names: Record<string, string> = {
  Inbound: "Purchase",
  Outbound: "Sale",
  Transfers: "Transfer",
  "Stock counts": "Count",
  "Material requests": "Material",
  Replenishment: "Replenishment",
};
export function Records() {
  const { page, s, scope, form, show, can, search, toast, go } = useUI();
  const [q, query] = useState(search),
    [pageNo, turn] = useState(0);
  const [order, sort] = useState(""),
    [desc, flip] = useState(false),
    [status, filter] = useState("");
  const admin = can(),
    manager = can("Manager"),
    inv = can("Manager", "Inventory"),
    keeper = can("Storekeeper", "Manager"),
    staff = s.user.role !== "Employee";
  const { bins, balances, movements, docs, stock, low } = scoped(s, scope);
  const label = (item: Row) =>
    show({ kind: "label", title: "Print label", item: item.raw || item });
  const document = (item: Row) =>
    show({ kind: "doc", title: item.number, item });
  const wh = (id: string) => find(s.warehouses, id).name;
  const bin = (id: string) => find(s.bins, id);
  const prod = (id: string) => find(s.products, id);
  const add = (ok: boolean, name: string, action: string): Action[] =>
    ok ? [[name, action]] : [];
  const stockRows = balances
    .filter((b) => b.physical || b.reserved)
    .map((r) => ({
      ...r,
      Product: prod(r.productId).name,
      SKU: prod(r.productId).sku,
      Warehouse: wh(bin(r.binId).warehouseId),
      Bin: bin(r.binId).code,
      Lot: r.batch || r.serial,
      "On hand": r.status === "Transit" ? 0 : r.physical,
      Reserved: r.reserved,
      Available: available(r),
      Transit: r.status === "Transit" ? r.physical : 0,
      Status: r.expiry && r.expiry < today() ? "Expired" : r.status,
      Expiry: r.expiry,
    }));
  const products = (rows: Row[]) =>
    rows.map((r) => ({
      ...r,
      Product: r.name,
      SKU: r.sku,
      Category: find(s.categories, r.categoryId).name,
      Unit: r.unit,
      Type: r.kind,
      Tracking: r.tracking,
      Minimum: r.minimum,
      Available: r.free,
      Status:
        r.free === 0
          ? "Out of stock"
          : r.free < r.minimum
            ? "Low stock"
            : "Available",
    }));
  const docsFor = (list: Row[]) =>
    list.map((d) => ({
      ...d,
      Document: d.number,
      Type: d.type,
      Warehouse: wh(d.warehouseId),
      Party:
        find(s.parties, d.partyId).name ||
        find(s.users, d.employeeId).name ||
        d.note,
      Items: d.line_document.map((l: Row) => prod(l.productId).name).join(", "),
      Qty: sum(d.line_document, (l) => l.requested),
      Priority: d.priority,
      Status: d.status,
      Date: stamp(d.createdAt),
    }));
  const mat = docs
    .filter((d) => d.type === "Material")
    .flatMap((d) =>
      d.line_document.map((l: Row) => ({
        ...d,
        line: l,
        Employee: find(s.users, d.employeeId).name,
        Department: find(s.users, d.employeeId).department,
        Request: d.number,
        Product: prod(l.productId).name,
        Requested: l.requested,
        Approved: l.approved,
        Allocated: sum(l.allocation_line, (a) => a.allocated),
        Held: sum(l.allocation_line, (a) => a.reserved),
        Issued: l.processed,
        Returned: l.returned,
        Status: d.status,
        Custody: l.allocation_line
          .flatMap((a: Row) => a.custody_allocation)
          .map((a: Row) => a.condition)
          .join(", "),
        Reference: d.reference,
        Due: d.due,
      })),
    );
  const log = movements.map((r) => {
    const b = find(balances, r.balanceId);
    return {
      ...r,
      raw: b,
      Date: stamp(r.createdAt),
      Movement: r.action,
      Product: prod(b.productId).name,
      SKU: prod(b.productId).sku,
      Bin: bin(b.binId).code,
      Warehouse: wh(bin(b.binId).warehouseId),
      Physical: r.delta,
      Held: r.hold,
      Method: r.method,
      Operator: find(s.users, r.actorId).name,
      Reason: r.reason,
      Reference: docs.find((d) =>
        d.line_document.some((l: Row) => l.id === r.lineId),
      )?.number,
    };
  });
  const yes = inv || keeper;
  const buttons: Record<string, Action[]> = {
    Inbound: add(can("Manager", "Purchase"), "Purchase order", "purchases"),
    Outbound: add(can("Manager", "Dispatch"), "Sales order", "sales"),
    Transfers: add(yes, "New transfer", "transfers"),
    "Stock counts": add(yes, "Record count", "counts"),
    "Material requests": add(
      can("Manager", "Employee", "Storekeeper"),
      "Request materials",
      "requests",
    ),
  };
  const configs: Record<string, Config> = {
    "My picks": {
      columns: ["Document", "Items", "Qty", "Warehouse", "Status", "Date"],
      rows: docsFor(
        docs.filter(
          (d) =>
            d.type === "Material" &&
            d.employeeId === s.user.id &&
            ["Reserved", "Partial"].includes(d.status),
        ),
      ),
      open: document,
      desc: "Your approved picks that still have stock reserved",
    },
    "Pick exceptions": {
      columns: [
        "Document",
        "Items",
        "Warehouse",
        "Bin",
        "Outstanding",
        "Status",
        "Reason",
      ],
      rows: keeper
        ? docs
            .filter(
              (d) =>
                d.type === "Material" &&
                ["Reserved", "Partial"].includes(d.status),
            )
            .flatMap((d) =>
              d.line_document.flatMap((line: Row) =>
                line.allocation_line.flatMap((allocation: Row) => {
                  const latest = s.lights.find(
                    (entry) => entry.allocationId === allocation.id,
                  );
                  if (!latest || !pickFailure(latest) || !allocation.reserved)
                    return [];
                  const position = find(balances, allocation.balanceId);
                  return [
                    {
                      ...d,
                      pickAllocationId: allocation.id,
                      Document: d.number,
                      Items: prod(line.productId).name,
                      Warehouse: wh(d.warehouseId),
                      Bin: bin(position.binId).code,
                      Outstanding: allocation.reserved,
                      Status: latest.state,
                      Reason: latest.error || "Light cancelled",
                    },
                  ];
                }),
              ),
            )
        : [],
      open: (item) =>
        show({
          kind: "doc",
          title: item.number,
          item,
          pickAllocationId: item.pickAllocationId,
        }),
      desc: "Failed, timed-out or cancelled lights with stock still held. Open a request to review recovery options.",
    },
    Inventory: {
      columns: [
        "Product",
        "SKU",
        "Warehouse",
        "Bin",
        "Lot",
        "On hand",
        "Reserved",
        "Available",
        "Transit",
        "Status",
        "Expiry",
      ],
      rows: stockRows,
      open: label,
      labels: true,
      actions: [
        ...add(yes, "Opening stock", "opening"),
        ...add(inv, "Adjust stock", "adjust"),
      ],
    },
    Products: {
      columns: [
        "Product",
        "SKU",
        "Category",
        "Unit",
        "Type",
        "Tracking",
        "Minimum",
        "Available",
      ],
      rows: products(stock),
      open: label,
      labels: true,
      actions: add(inv, "Add product", "products"),
    },
    "Low stock": {
      columns: ["Product", "SKU", "Category", "Minimum", "Available", "Status"],
      rows: products(low),
      open: label,
      actions: buttons.Inbound,
    },
    Categories: {
      columns: ["Category", "Parent", "Products"],
      rows: s.categories.map((r) => ({
        Category: r.name,
        Parent: find(s.categories, r.parentId).name,
        Products: stock.filter((x) => x.categoryId === r.id).length,
      })),
      actions: add(inv, "Add category", "categories"),
    },
    Locations: {
      columns: [
        "Bin",
        "Zone",
        "Warehouse",
        "Type",
        "Capacity",
        "Occupied",
        "Status",
      ],
      rows: bins.map((r) => ({
        ...r,
        Bin: r.code,
        Zone: r.zone,
        Warehouse: wh(r.warehouseId),
        Type: r.kind,
        Capacity: r.capacity,
        Occupied: sum(
          balances.filter((b) => b.binId === r.id && b.status !== "Transit"),
          (b) => b.physical,
        ),
        Status: r.restricted ? "Restricted" : "Active",
      })),
      open: label,
      labels: true,
      actions: add(inv, "Add location", "bins"),
    },
    "Stock ledger": {
      columns: [
        "Date",
        "Movement",
        "Product",
        "Reference",
        "Warehouse",
        "Bin",
        "Physical",
        "Held",
        "Operator",
        "Method",
        "Reason",
      ],
      rows: log,
      open: label,
      more: (r) => (
        <div className="tools">
          {inv && ["Opening", "Adjustment"].includes(r.Movement) && (
            <button
              className="link"
              onClick={(e) => {
                e.stopPropagation();
                form("reverse", "Reverse " + r.Movement, { movementId: r.id });
              }}
            >
              Reverse
            </button>
          )}
          <button className="link" aria-label="View label">
            <ChevronRight />
          </button>
        </div>
      ),
      desc: "Physical and reservation changes · latest 5,000 entries",
    },
    "Material ledger": {
      columns: [
        "Employee",
        "Department",
        "Request",
        "Product",
        "Requested",
        "Approved",
        "Allocated",
        "Held",
        "Issued",
        "Returned",
        "Custody",
        "Reference",
        "Due",
        "Status",
      ],
      rows: mat,
      open: document,
    },
    "Pick-to-Light": {
      columns: [
        "Device",
        "Warehouse",
        "Bin",
        "Status",
        "Firmware",
        "Last seen",
        "Last command",
        "Device ID",
      ],
      rows: s.devices
        .filter((r) => !scope || bin(r.binId).warehouseId === scope)
        .map((r) => ({
          Device: r.name,
          Warehouse: wh(bin(r.binId).warehouseId),
          Bin: bin(r.binId).code,
          Status:
            r.lastSeen && Date.now() - Date.parse(r.lastSeen) < 45000
              ? "Online"
              : "Offline",
          Firmware: r.firmware,
          "Last seen": r.lastSeen && stamp(r.lastSeen),
          "Last command": s.lights.find((x) => x.deviceId === r.id)?.state,
          "Device ID": r.id,
        })),
      actions: add(can("Manager", "Integration"), "Register device", "devices"),
    },
    Companies: {
      columns: ["Company", "Code", "Branches"],
      rows: s.companies.map((r) => ({
        Company: r.name,
        Code: r.code,
        Branches: s.branches.filter((v) => v.companyId === r.id).length,
      })),
      actions: add(admin, "Add company", "companies"),
    },
    Branches: {
      columns: ["Branch", "Code", "Company"],
      rows: s.branches.map((r) => ({
        Branch: r.name,
        Code: r.code,
        Company: find(s.companies, r.companyId).name,
      })),
      actions: add(admin, "Add branch", "branches"),
    },
    Warehouses: {
      columns: ["Warehouse", "Code", "Branch", "Bins"],
      rows: s.warehouses.map((r) => ({
        Warehouse: r.name,
        Code: r.code,
        Branch: find(s.branches, r.branchId).name,
        Bins: s.bins.filter((b) => b.warehouseId === r.id).length,
      })),
      actions: add(admin, "Add warehouse", "warehouses"),
    },
    "Trading partners": {
      columns: ["Name", "Type"],
      rows: s.parties.map((r) => ({ Name: r.name, Type: r.kind })),
      actions: add(
        can("Manager", "Dispatch", "Purchase"),
        "Add partner",
        "parties",
      ),
    },
    "Users & access": {
      columns: ["Name", "Login", "Department", "Role", "Warehouses", "Status"],
      rows: s.users.map((r) => ({
        ...r,
        Name: r.name,
        Login: r.login,
        Department: r.department,
        Role: r.role,
        Warehouses:
          r.role === "Admin"
            ? "All"
            : r.grant_user.map((v: Row) => wh(v.warehouseId)).join(", "),
        Status: r.active ? "Active" : "Disabled",
      })),
      actions: add(admin, "New user", "users"),
      more: (r) =>
        r.id !== s.user.id && (
          <button
            className="link"
            onClick={() =>
              form("access", "Edit permissions", {
                userId: r.id,
                role: r.role,
                active: r.active,
                sites: r.grant_user.map((g: Row) => g.warehouseId),
              })
            }
          >
            Edit access
          </button>
        ),
    },
    "Audit log": {
      columns: ["Date", "Action", "Actor", "Warehouse", "Document", "Details"],
      rows: s.audit.map((r) => ({
        Date: stamp(r.createdAt),
        Action: r.action,
        Actor: find(s.users, r.actorId).name,
        Warehouse: wh(r.warehouseId),
        Document: find(docs, r.documentId).number,
        Details: JSON.stringify(r.details),
      })),
      desc: "Latest 500 events",
    },
    "ERP integration": {
      columns: ["Name", "Profile", "Company", "Status"],
      rows: s.connections.map((r) => ({
        ...r,
        Name: r.name,
        Profile: r.profile,
        Company: r.mapping.company,
        Status: r.enabled ? "Active" : "Paused",
      })),
      actions: add(admin, "Connect ERP", "connections"),
      more: (r) => (
        <button
          className="link"
          onClick={() =>
            form(
              "toggle-connection",
              r.enabled ? "Pause connection" : "Resume connection",
              { id: r.id, enabled: !r.enabled },
            )
          }
        >
          {r.enabled ? "Pause" : "Resume"}
        </button>
      ),
    },
    "Sync history": {
      columns: [
        "ERP",
        "Event",
        "Date",
        "Attempts",
        "Reference",
        "Status",
        "Error",
      ],
      rows: s.deliveries.map((r) => ({
        ...r,
        ERP: find(s.connections, r.connectionId).name,
        Event: r.payload.action,
        Date: stamp(r.createdAt),
        Attempts: r.attempts,
        Reference: r.reference,
        Status: r.state,
        Error: r.error,
      })),
      more: (r) =>
        ["Retry", "Failed"].includes(r.state) ? (
          <button
            className="link"
            onClick={() => form("retry", "Retry delivery", { id: r.id })}
          >
            Retry
          </button>
        ) : r.state === "Delivered" ? (
          <button
            className="link"
            onClick={() =>
              form("verify-delivery", "Compare ERP reference", { id: r.id })
            }
          >
            Compare
          </button>
        ) : null,
    },
    Reports: {
      columns: [
        "Category",
        "SKUs",
        "On hand",
        "Available",
        "Reserved",
        "Low stock",
      ],
      rows: s.categories.map((r) => {
        const skus = stock.filter((p) => p.categoryId === r.id),
          b = balances.filter((x) => find(skus, x.productId).id);
        return {
          Category: r.name,
          SKUs: skus.length,
          "On hand": sum(b, (x) => (x.status === "Transit" ? 0 : x.physical)),
          Available: sum(b, available),
          Reserved: sum(b, (x) => x.reserved),
          "Low stock": skus.filter((x) => x.free < x.minimum).length,
        };
      }),
      desc: "Inventory by category · use the warehouse selector to compare sites",
    },
  };
  const config = configs[page] || {
    columns: [
      "Document",
      "Items",
      "Qty",
      "Warehouse",
      "Party",
      "Priority",
      "Status",
      "Date",
    ],
    rows: docsFor(docs.filter((d) => d.type === names[page])),
    open: document,
    actions: buttons[page],
  };
  const { columns, rows, open, actions = [], labels, more } = config;
  const filtered = rows.filter(
    (r) =>
      (!status || r.Status === status) &&
      columns.some((key) =>
        String(r[key] ?? "")
          .toLowerCase()
          .includes(q.toLowerCase()),
      ),
  );
  if (order)
    filtered.sort(
      (a, b) =>
        (desc ? -1 : 1) *
        (order === "Date" && a.createdAt
          ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
          : String(a[order] ?? "").localeCompare(
              String(b[order] ?? ""),
              undefined,
              { numeric: true },
            )),
    );
  const start = pageNo * 12;
  const options = [...new Set(rows.map((r) => r.Status).filter(Boolean))];
  async function download(excel = false) {
    const mapped = filtered.map((r) => columns.map((k) => r[k] ?? ""));
    let blob: Blob;
    if (excel) {
      const { Workbook } = await import("exceljs");
      const book = new Workbook(),
        sheet = book.addWorksheet("Report");
      sheet.addRows([columns, ...mapped]);
      sheet.getRow(1).font = { bold: true };
      sheet.columns.forEach((c) => (c.width = 22));
      blob = new Blob([await book.xlsx.writeBuffer()]);
    } else
      blob = new Blob(
        [Papa.unparse([columns, ...mapped], { escapeFormulae: true })],
        { type: "text/csv" },
      );
    const a = documentGlobal.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = page + (excel ? ".xlsx" : ".csv");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{page}</h1>
          <p>
            {config.desc ||
              num(rows.length) +
                " records · " +
                (wh(scope) || "All warehouses")}
          </p>
        </div>
        <div className="tools">
          {page === "Products" && inv && (
            <button
              className="secondary"
              onClick={() => form("import", "Import products")}
            >
              <FileUp />
              Import
            </button>
          )}
          {page === "ERP integration" && (
            <button className="secondary" onClick={() => go("Sync history")}>
              Sync history <ArrowRight />
            </button>
          )}
          {page === "Stock ledger" &&
            can("Manager", "Inventory", "Auditor") && (
              <button
                className="secondary"
                onClick={async () => {
                  try {
                    const v = await api("reconcile");
                    toast(
                      v.checked +
                        " balances checked · " +
                        v.discrepancies.length +
                        " discrepancies",
                    );
                  } catch (e: any) {
                    toast(e.message);
                  }
                }}
              >
                <ShieldCheck />
                Reconcile
              </button>
            )}
          {actions.map(([label, key], i) => (
            <button
              className={i ? "secondary" : "primary"}
              key={key}
              onClick={() => form(key, label)}
            >
              <Plus />
              {label}
            </button>
          ))}
        </div>
      </div>
      <section className="panel">
        <div className="tabletools">
          <div className="searchfield">
            <Search />
            <input
              placeholder={"Search " + page.toLowerCase()}
              value={q}
              onChange={(e) => {
                query(e.target.value);
                turn(0);
              }}
            />
          </div>
          {options.length > 0 && (
            <select
              value={status}
              onChange={(e) => {
                filter(e.target.value);
                turn(0);
              }}
            >
              <option value="">All statuses</option>
              {options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          )}
          <div className="tools push">
            {labels && filtered.length > 0 && (
              <button
                className="secondary"
                onClick={() =>
                  show({
                    kind: "labels",
                    item: { rows: filtered.slice(start, start + 12) },
                    title: "Print page labels",
                  })
                }
              >
                <Printer />
                Labels
              </button>
            )}
            <Menu
              className="secondary"
              label={
                <>
                  <Download />
                  Export
                </>
              }
            >
              <button onClick={() => download()}>CSV file</button>
              <button onClick={() => download(true)}>Excel workbook</button>
              <button onClick={() => window.print()}>Print page / PDF</button>
            </Menu>
          </div>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                {columns.map((k) => (
                  <th key={k}>
                    <button
                      onClick={() => {
                        sort(k);
                        flip(order === k && !desc);
                        turn(0);
                      }}
                    >
                      {k}
                      <ArrowUpDown size={12} />
                    </button>
                  </th>
                ))}
                {(open || more) && <th />}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(start, start + 12).map((r, i) => (
                <tr
                  key={i}
                  onClick={open ? () => open(r) : undefined}
                  className={open ? "clickable" : ""}
                >
                  {columns.map((k, j) => (
                    <td key={k} title={String(r[k] ?? "")}>
                      {k === "Status" ? (
                        <Status value={r[k]} />
                      ) : j === 0 ? (
                        <b>{r[k]}</b>
                      ) : typeof r[k] === "number" ? (
                        num(r[k])
                      ) : (
                        r[k] || "—"
                      )}
                    </td>
                  ))}
                  {(open || more) && (
                    <td>
                      {more ? (
                        more(r)
                      ) : (
                        <button className="link" aria-label="Open record">
                          <ChevronRight />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && (
          <div className="empty">
            {q || status ? "No matching records" : "No records yet"}
          </div>
        )}
        <div className="pagination">
          {filtered.length ? start + 1 : 0}–
          {Math.min(filtered.length, start + 12)} of {filtered.length}
          <button
            className="secondary"
            aria-label="Previous page"
            disabled={!pageNo}
            onClick={() => turn(pageNo - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            className="secondary"
            aria-label="Next page"
            disabled={start + 12 >= filtered.length}
            onClick={() => turn(pageNo + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </section>
    </>
  );
}
const documentGlobal = window.document;
