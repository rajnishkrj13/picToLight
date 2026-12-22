import { useState } from "react";
import { SetupChecklist } from "./SetupChecklist";
import {
  AreaChart,
  Area,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  TriangleAlert,
  ArrowRight,
  CalendarDays,
  Plus,
  ClipboardList,
  ArrowLeftRight,
  ScanLine,
  Boxes,
  PackagePlus,
  ShoppingCart,
  ChevronRight,
  Box,
} from "lucide-react";
import {
  useUI,
  num,
  scoped,
  find,
  sum,
  Menu,
  Movement,
  Status,
  statusDone,
  available,
  Row,
} from "./shared";
const palette = [
  "#0ca68d",
  "#5979ed",
  "#a47bec",
  "#f6ad46",
  "#70c4df",
  "#9aa7bb",
];
const day = (d: Date) => d.toISOString().slice(0, 10);
function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="charttip">
      <b>{label}</b>
      {payload.map((v: any) => (
        <div key={v.name}>
          <i style={{ background: v.color }} />
          {v.name} <b>{num(v.value)}</b>
        </div>
      ))}
    </div>
  );
}
export function Quick() {
  const { can, form, show, s } = useUI();
  const enabled = (name: string) =>
    !s.tenant.plan?.modules || s.tenant.plan.modules.includes(name);
  return (
    <Menu
      className="primary"
      label={
        <>
          <Plus />
          Quick action
        </>
      }
    >
      {enabled("catalog") && can("Inventory", "Manager") && (
        <button onClick={() => form("products", "Add product")}>
          <PackagePlus />
          Add product
        </button>
      )}
      {enabled("inventory") && can("Storekeeper", "Inventory", "Manager") && (
        <button onClick={() => form("opening", "Opening stock")}>
          <Boxes />
          Enter opening stock
        </button>
      )}
      {enabled("inbound") && can("Manager", "Purchase") && (
        <button onClick={() => form("purchases", "New purchase order")}>
          <ShoppingCart />
          Purchase order
        </button>
      )}
      {enabled("outbound") && can("Manager", "Dispatch") && (
        <button onClick={() => form("sales", "New sales order")}>
          <ArrowUpFromLine />
          Sales order
        </button>
      )}
      {enabled("staff") && can("Manager", "Storekeeper", "Employee") && (
        <button onClick={() => form("requests", "Request materials")}>
          <ClipboardList />
          Request materials
        </button>
      )}
      {enabled("inventory") && can("Manager", "Inventory", "Storekeeper") && (
        <button onClick={() => form("transfers", "New transfer")}>
          <ArrowLeftRight />
          Transfer stock
        </button>
      )}
      <button onClick={() => show({ kind: "scan", title: "Scan a code" })}>
        <ScanLine />
        Scan code
      </button>
    </Menu>
  );
}
export function Dashboard() {
  const { s, scope, go, show } = useUI();
  const [days, range] = useState(7);
  const { docs, stock, low, balances, movements } = scoped(s, scope);
  if (s.user.role === "Employee") {
    return (
      <>
        <div className="pagehead">
          <div>
            <h1>My materials</h1>
            <p>
              {s.user.name} · {s.user.department}
            </p>
          </div>
          <div className="tools">
            {(!s.tenant.plan?.modules ||
              s.tenant.plan.modules.includes("staff")) && (
              <button className="secondary" onClick={() => go("My picks")}>
                My picks
              </button>
            )}
            <Quick />
          </div>
        </div>
        <div className="tasklist">
          {docs.map((d) => (
            <button
              key={d.id}
              className="panel task"
              onClick={() => show({ kind: "doc", title: d.number, item: d })}
            >
              <ClipboardList />
              <div>
                <b>{d.number}</b>
                <p>{d.note}</p>
              </div>
              <Status value={d.status} />
              <ChevronRight />
            </button>
          ))}
          {!docs.length && (
            <div className="empty">
              No requests yet. Use Quick action to request materials.
            </div>
          )}
        </div>
      </>
    );
  }
  const physical = balances.filter((b) => b.status !== "Transit");
  const total = sum(physical, (b) => b.physical);
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.now() - (days - i - 1) * 86400000);
    const dateKey = day(date);
    const list = movements.filter((m) => m.createdAt.startsWith(dateKey));
    const later = movements.filter((m) => m.createdAt.slice(0, 10) > dateKey);
    const incoming = list.filter((m) =>
      ["Receipt", "Opening", "GRN", "Return"].includes(m.action),
    );
    const outgoing = list.filter((m) =>
      ["Dispatch", "Material issue", "Stock issue"].includes(m.action),
    );
    return {
      date: date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      received: sum(incoming, (m) => m.delta),
      issued: sum(outgoing, (m) => -m.delta),
      receipts: incoming.length,
      issues: outgoing.length,
      total:
        total -
        sum(later, (m) =>
          find(balances, m.balanceId).status !== "Transit" ? m.delta : 0,
        ),
      alerts: stock.filter(
        (p) =>
          p.free -
            sum(later, (m) => {
              const b = find(balances, m.balanceId);
              return b.status === "Available" && b.productId === p.id
                ? m.delta - m.hold
                : 0;
            }) <
          p.minimum,
      ).length,
    };
  });
  const stats = [
    {
      label: "Total stock",
      value: total,
      detail: num(stock.length) + " active SKUs",
      color: "#0ca68d",
      tone: "green",
      icon: Package,
      field: "total",
      page: "Inventory",
    },
    {
      label: "Inbound units",
      value: sum(series, (v) => v.received),
      detail: sum(series, (v) => v.receipts) + " receipts",
      color: "#517aee",
      tone: "blue",
      icon: ArrowDownToLine,
      field: "received",
      page: "Inbound",
    },
    {
      label: "Outbound units",
      value: sum(series, (v) => v.issued),
      detail: sum(series, (v) => v.issues) + " issues & dispatches",
      color: "#9668df",
      tone: "purple",
      icon: ArrowUpFromLine,
      field: "issued",
      page: "Outbound",
    },
    {
      label: "Low stock",
      value: low.length,
      detail: "SKUs below minimum",
      color: "#ed972d",
      tone: "orange",
      icon: TriangleAlert,
      field: "alerts",
      page: "Low stock",
    },
  ];
  const categories = s.categories
    .map((cat) => ({
      name: cat.name,
      value: sum(physical, (b) =>
        find(stock, b.productId).categoryId === cat.id ? b.physical : 0,
      ),
    }))
    .filter((cat) => cat.value > 0)
    .sort((a, b) => b.value - a.value);
  const slices =
    categories.length <= 5
      ? categories
      : [
          ...categories.slice(0, 4),
          { name: "Other", value: sum(categories.slice(4), (v) => v.value) },
        ];
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Warehouse overview</h1>
          <p>
            {new Date().toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}{" "}
            <span className="middot">·</span>{" "}
            {scope
              ? find(s.warehouses, scope).name
              : s.warehouses.length + " warehouses"}
          </p>
        </div>
        <div className="tools">
          <Menu
            className="secondary"
            label={
              <>
                <CalendarDays />
                Last {days} days
              </>
            }
          >
            {[7, 14, 30].map((d) => (
              <button key={d} onClick={() => range(d)}>
                Last {d} days
              </button>
            ))}
          </Menu>
          <Quick />
        </div>
      </div>
      <SetupChecklist />
      <section className="stats">
        {stats.map(
          ({ icon: Icon, label, color, tone, field, value, detail, page }) => (
            <button className="stat panel" key={field} onClick={() => go(page)}>
              <div className="cell">
                <span className={"tile " + tone}>
                  <Icon />
                </span>
                {label}
              </div>
              <strong>{num(value)}</strong>
              <small>{detail}</small>
              {field === "alerts" ? (
                <div className="spark alertbars">
                  {series.slice(-14).map((r, i) => (
                    <i
                      key={i}
                      style={{
                        height:
                          8 +
                          Math.min(
                            90,
                            (90 * r.alerts) / Math.max(stock.length, 1),
                          ) +
                          "%",
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div className="spark">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={series}
                      margin={{ top: 4, right: 1, bottom: 1, left: 1 }}
                    >
                      <defs>
                        <linearGradient id={field} x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0"
                            stopColor={color}
                            stopOpacity=".21"
                          />
                          <stop
                            offset="1"
                            stopColor={color}
                            stopOpacity=".01"
                          />
                        </linearGradient>
                      </defs>
                      <YAxis hide domain={["dataMin", "dataMax"]} />
                      <Area
                        isAnimationActive={false}
                        dataKey={field}
                        type="monotone"
                        strokeWidth={2}
                        stroke={color}
                        fill={"url(#" + field + ")"}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </button>
          ),
        )}
      </section>
      <section className="insights">
        <div className="panel trend">
          <div className="paneltop">
            <h2>Stock movement</h2>
            <div className="legend">
              <span>
                <i />
                Inbound
              </span>
              <span>
                <i style={{ background: "#8570e8" }} />
                Outbound
              </span>
            </div>
          </div>
          <div className="graph">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={series}
                margin={{ left: 0, right: 22, top: 10, bottom: 0 }}
              >
                <defs>
                  {["#0ca68d", "#8570e8"].map((v, i) => (
                    <linearGradient
                      key={v}
                      id={"area" + i}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={v} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={v} stopOpacity={0.01} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--grid)"
                  strokeDasharray="4 4"
                />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={11}
                  fontSize={11}
                  stroke="var(--muted)"
                  minTickGap={15}
                />
                <YAxis
                  axisLine={false}
                  width={50}
                  tickLine={false}
                  tickMargin={10}
                  fontSize={11}
                  stroke="var(--muted)"
                />
                <Tooltip
                  content={<Tip />}
                  cursor={{ stroke: "var(--line)", strokeDasharray: "3 3" }}
                />
                {["received", "issued"].map((key, i) => (
                  <Area
                    key={key}
                    type="monotone"
                    dataKey={key}
                    name={i ? "Outbound" : "Inbound"}
                    isAnimationActive={false}
                    strokeWidth={2.6}
                    fill={"url(#area" + i + ")"}
                    stroke={i ? "#8570e8" : "#0ca68d"}
                    dot={
                      days === 7
                        ? { r: 3, strokeWidth: 2, fill: "var(--panel)" }
                        : false
                    }
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel split">
          <div className="paneltop">
            <h2>Stock by category</h2>
            <button
              className="icon"
              aria-label="Category report"
              onClick={() => go("Reports")}
            >
              <ArrowRight />
            </button>
          </div>
          {total ? (
            <div className="breakdown">
              <div className="donut">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={slices}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="72%"
                      outerRadius="97%"
                      stroke="none"
                      paddingAngle={slices.length > 1 ? 2 : 0}
                      startAngle={90}
                      endAngle={-270}
                      cornerRadius={3}
                      isAnimationActive={false}
                    >
                      {slices.map((x, i) => (
                        <Cell key={x.name} fill={palette[i]} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div>
                  <b>{num(total)}</b>
                  <small>Units</small>
                </div>
              </div>
              <div className="categorylist">
                {slices.map((cat, i) => (
                  <div key={cat.name}>
                    <i style={{ background: palette[i] }} />
                    {cat.name}
                    <b>{Math.round((cat.value / total) * 100)}%</b>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="empty">No inventory yet</div>
          )}
        </div>
      </section>
      <section className="panel recent">
        <div className="paneltop">
          <h2>Recent movements</h2>
          <button className="link" onClick={() => go("Stock ledger")}>
            View ledger <ArrowRight />
          </button>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                {[
                  "Movement",
                  "Product",
                  "Bin",
                  "Quantity",
                  "Operator",
                  "Date & time",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {movements.slice(0, 6).map((r) => (
                <Movement key={r.id} r={r} />
              ))}
            </tbody>
          </table>
          {!movements.length && (
            <div className="empty">Your first movement will appear here.</div>
          )}
        </div>
      </section>
    </>
  );
}
