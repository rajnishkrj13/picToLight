import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  LayoutDashboard,
  Boxes,
  Package,
  MapPinned,
  Warehouse,
  ClipboardList,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowLeftRight,
  Users,
  Lightbulb,
  ChartNoAxesColumn,
  Settings,
  Search,
  ScanLine,
  Bell,
  PanelLeft,
  Moon,
  Sun,
  LogOut,
  ChevronRight,
  ChevronDown,
  Building2,
  ArrowRight,
  Check,
  History,
  Layers,
  Truck,
  Shield,
  TriangleAlert,
  Plug,
  Box,
  Menu as MenuIcon,
  RefreshCcw,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import {
  Brand,
  Menu,
  Context,
  Row,
  State,
  Popup,
  api,
  Loading,
  Modal,
  Scan,
  Labels,
  find,
  scoped,
  statusDone,
  Status,
  useUI,
} from "./shared";
import { Dashboard } from "./Dashboard";
import { Records } from "./Records";
import { ActionForm } from "./Forms";
import { Document } from "./Document";
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true } },
});
function Login() {
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<{
    tenant: string;
    login: string;
    password: string;
    otp: string;
  }>();
  const [error, set] = useState("");
  const submit = handleSubmit(async (values) => {
    try {
      const parsed = z
        .object({
          tenant: z.string().trim().min(1),
          login: z.string().trim().min(1),
          password: z.string().min(1),
          otp: z.string().optional(),
        })
        .parse(values);
      await api("auth/login", { ...parsed, otp: parsed.otp || undefined });
      await client.resetQueries();
    } catch (e: any) {
      set(e.message);
    }
  });
  return (
    <div className="login">
      <div className="loginart">
        <Brand />
        <div>
          <div className="arttitle">
            Smart Warehouse <span>OS</span>
          </div>
          <p>Inventory, fulfillment and material control</p>
        </div>
        <img src="/warehouse.svg" alt="" />
      </div>
      <div className="signin">
        <form onSubmit={submit}>
          <Brand />
          <h1>Sign in</h1>
          <p>Enter your workspace and account details.</p>
          <label>
            Workspace code
            <input
              autoFocus
              autoCapitalize="characters"
              placeholder="Company code"
              required
              {...register("tenant")}
            />
          </label>
          <label>
            Username
            <input
              autoComplete="username"
              placeholder="Your username"
              required
              {...register("login")}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Your password"
              required
              {...register("password")}
            />
          </label>
          <label>
            Authenticator code if enabled
            <input
              autoComplete="one-time-code"
              placeholder="6-digit code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              {...register("otp")}
            />
          </label>
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
          <button className="primary" disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Sign in"}
            <ArrowRight />
          </button>
        </form>
      </div>
    </div>
  );
}
function Finder({ alerts, pages }: { alerts: boolean; pages: string[] }) {
  const { s, go, scope, show } = useUI();
  const [q, search] = useState("");
  const { low, docs, bins } = scoped(s, scope);
  const tasks = docs.filter((d) => !statusDone.includes(d.status));
  const results = [
    ...(!alerts
      ? pages.map((name) => ({ name, type: "Page", run: () => go(name) }))
      : []),
    ...(!alerts ? s.products : s.user.role === "Employee" ? [] : low).map(
      (p: Row) => ({
        name: p.name + " · " + p.sku,
        type: alerts ? "Low stock · " + p.free + " available" : "Product",
        run: () => show({ title: "Product label", kind: "label", item: p }),
      }),
    ),
    ...(!alerts
      ? bins.map((b) => ({
          name: b.code + " · " + find(s.warehouses, b.warehouseId).name,
          type: "Bin",
          run: () => show({ title: "Bin label", kind: "label", item: b }),
        }))
      : []),
    ...(alerts ? tasks : docs).map((d) => ({
      name: d.number + " · " + d.type,
      type: d.status,
      run: () => show({ title: d.number, kind: "doc", item: d }),
    })),
    ...s.deliveries
      .filter((d) => ["Failed", "Retry"].includes(d.state))
      .map((d) => ({
        name: d.payload.action + " · ERP",
        type: d.state,
        run: () => go("Sync history"),
      })),
  ];
  const filtered = results.filter((r) =>
    (r.name + " " + r.type).toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="body">
      <div className="searchfield">
        <Search />
        <input
          autoFocus
          placeholder={
            alerts ? "Filter alerts" : "Find products, bins, documents or pages"
          }
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="finder">
        {filtered.slice(0, 60).map((r, i) => (
          <button key={i} onClick={r.run}>
            <div>
              {r.name}
              <small>{r.type}</small>
            </div>
            <ChevronRight />
          </button>
        ))}
        {!filtered.length && (
          <div className="empty">
            {alerts ? "No alerts" : "No matching records"}
          </div>
        )}
      </div>
    </div>
  );
}
type Entry = [string, any, string[]?];
function Workspace({ s, refresh }: { s: State; refresh: () => Promise<any> }) {
  const [page, navigate] = useState("Dashboard"),
    [search, setSearch] = useState("");
  const [scope, choose] = useState(""),
    [popup, show] = useState<Popup>();
  const [mobile, toggle] = useState(false),
    [compact, shrink] = useState(false),
    [dark, theme] = useState(localStorage.getItem("theme") === "dark");
  const [message, toast] = useState(""),
    [expanded, expand] = useState(""),
    [connected, online] = useState(false);
  const can = (...roles: string[]) => ["Admin", ...roles].includes(s.user.role);
  const employee = s.user.role === "Employee";
  const { docs, low } = scoped(s, scope);
  const pending = docs.filter((d) => !statusDone.includes(d.status));
  const nav: [string, Entry[]][] = employee
    ? [
        [
          "Workspace",
          [
            ["Dashboard", LayoutDashboard],
            ["Material requests", ClipboardList],
            ["My picks", Lightbulb],
            ["Material ledger", History],
          ],
        ],
      ]
    : [
        [
          "Workspace",
          [
            ["Dashboard", LayoutDashboard],
            [
              "Inventory",
              Boxes,
              ["Inventory", "Low stock", "Stock counts", "Replenishment"],
            ],
            ["Products", Package, ["Products", "Categories"]],
            ["Locations", MapPinned],
            ["Stock ledger", History],
          ],
        ],
        [
          "Operations",
          [
            ["Inbound", ArrowDownToLine],
            ["Outbound", ArrowUpFromLine],
            ["Transfers", ArrowLeftRight],
            [
              "Materials",
              ClipboardList,
              [
                "Material requests",
                "My picks",
                "Pick exceptions",
                "Material ledger",
              ],
            ],
            ["Pick-to-Light", Lightbulb],
          ],
        ],
        [
          "Management",
          [
            ["Reports", ChartNoAxesColumn],
            [
              "Organization",
              Building2,
              ["Companies", "Branches", "Warehouses", "Trading partners"],
            ],
            ...(can()
              ? ([
                  [
                    "ERP integration",
                    Plug,
                    ["ERP integration", "Sync history"],
                  ],
                  ["Users & access", Users],
                ] as Entry[])
              : []),
            ...(can("Auditor") ? ([["Audit log", Shield]] as Entry[]) : []),
          ],
        ],
      ];
  const modules = s.tenant.plan?.modules;
  const gate: Record<string, string> = {
    Products: "catalog",
    Locations: "catalog",
    Inventory: "inventory",
    "Low stock": "inventory",
    "Stock counts": "inventory",
    Replenishment: "inventory",
    Categories: "catalog",
    "Stock ledger": "inventory",
    Inbound: "inbound",
    Outbound: "outbound",
    Transfers: "inventory",
    Materials: "staff",
    "Material requests": "staff",
    "My picks": "staff",
    "Pick exceptions": "hardware",
    "Material ledger": "staff",
    "Pick-to-Light": "hardware",
    "Sync history": "erp",
    Reports: "reports",
    "ERP integration": "erp",
  };
  for (const group of nav) {
    group[1] = group[1]
      .filter(
        ([name]) => !modules || !gate[name] || modules.includes(gate[name]),
      )
      .map(([name, icon, children]) => [
        name,
        icon,
        children?.filter(
          (child) =>
            (child !== "Pick exceptions" || can("Manager", "Storekeeper")) &&
            (!modules || !gate[child] || modules.includes(gate[child])),
        ),
      ]);
  }
  const pages = nav.flatMap((g) => g[1].flatMap((e) => e[2] || [e[0]]));
  const go = (v: string, q = "") => {
    if (modules && gate[v] && !modules.includes(gate[v])) {
      toast("This feature is disabled for your workspace.");
      return;
    }
    navigate(v);
    show(undefined);
    toggle(false);
    setSearch(q);
    expand(nav.flatMap((g) => g[1]).find((e) => e[2]?.includes(v))?.[0] || "");
    window.scrollTo(0, 0);
  };
  const form = (action: string, title: string, data?: Row) =>
    show({ kind: "form", action, title, data });
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => toast(""), 4500);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    let stopped = false,
      socket: WebSocket,
      timer: number;
    const start = () => {
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/events",
      );
      socket.onopen = () => online(true);
      socket.onmessage = () =>
        client.invalidateQueries({ queryKey: ["workspace"] });
      socket.onclose = () => {
        online(false);
        if (!stopped) timer = window.setTimeout(start, 5000);
      };
    };
    start();
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show({ kind: "search", title: "Search workspace" });
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket.close();
      window.removeEventListener("keydown", key);
    };
  }, []);
  const initials = s.user.name
    .split(" ")
    .map((v: string) => v[0])
    .slice(0, 2)
    .join("");
  async function logout() {
    try {
      await api("auth/logout", {});
      sessionStorage.removeItem("scan-drafts");
      client.clear();
      location.reload();
    } catch {
      toast("Unable to sign out. Retry when connected.");
    }
  }
  return (
    <Context.Provider
      value={{ s, scope, page, go, show, form, can, toast, search, refresh }}
    >
      <div
        className={
          "workspace " + (mobile ? "opened " : "") + (compact ? "compact" : "")
        }
      >
        {mobile && <div className="scrim" onClick={() => toggle(false)} />}
        <aside>
          <Brand />
          <nav>
            {nav.map(([heading, entries]) => (
              <div className="navgroup" key={heading}>
                <h3>{heading}</h3>
                {entries.map(([title, Icon, children]) => {
                  const active = children
                    ? children.includes(page)
                    : title === page;
                  return (
                    <div key={title}>
                      <button
                        className={"navitem " + (active ? "active" : "")}
                        onClick={() => {
                          if (children) {
                            expand(expanded === title ? "" : title);
                            if (!active) go(children[0]);
                          } else go(title);
                        }}
                      >
                        <Icon />
                        {title}
                        {children ? (
                          expanded === title ? (
                            <ChevronDown className="end" />
                          ) : (
                            <ChevronRight className="end" />
                          )
                        ) : null}
                      </button>
                      {children && expanded === title && (
                        <div className="sub">
                          {children.map((v) => (
                            <button
                              className={v === page ? "selected" : ""}
                              key={v}
                              onClick={() => go(v)}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="sidefoot">
            {can() && (
              <button
                className="navitem"
                onClick={() => form("settings", "Workspace settings")}
              >
                <Settings />
                Settings
              </button>
            )}
            <div className="tenant">
              <div className="avatar">
                <Building2 />
              </div>
              <div>
                {s.tenant.name}
                <small>
                  {s.tenant.code} ·{" "}
                  {s.connections.length ? "Integrated" : "Standalone"}
                </small>
              </div>
            </div>
          </div>
        </aside>
        <div className="stage">
          <header>
            <button
              aria-label="Toggle navigation"
              className="icon"
              onClick={() =>
                window.innerWidth <= 960 ? toggle(!mobile) : shrink(!compact)
              }
            >
              <PanelLeft />
            </button>
            <span className="rule" />
            <Menu
              className="sitepicker"
              label={
                <>
                  <Warehouse />
                  {find(s.warehouses, scope).name || "All warehouses"}
                </>
              }
            >
              {[{ id: "", name: "All warehouses" }, ...s.warehouses].map(
                (r) => (
                  <button key={r.id} onClick={() => choose(r.id)}>
                    {r.name}
                    {scope === r.id && <Check />}
                  </button>
                ),
              )}
            </Menu>
            <div className="topright">
              <button
                className="omnibox"
                aria-label="Search"
                onClick={() =>
                  show({ kind: "search", title: "Search workspace" })
                }
              >
                <Search />
                <span>Search anything…</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button
                className="icon scan"
                title="Scan code"
                onClick={() => show({ kind: "scan", title: "Scan a code" })}
              >
                <ScanLine />
              </button>
              <button
                className="icon theme"
                title="Switch theme"
                onClick={() => theme(!dark)}
              >
                {dark ? <Sun /> : <Moon />}
              </button>
              <button
                className="icon bell"
                aria-label="Notifications"
                onClick={() => show({ kind: "alerts", title: "Notifications" })}
              >
                <Bell />
                {(pending.length > 0 || (!employee && low.length > 0)) && <i />}
              </button>
              <span className="rule" />
              <Menu
                className="profile"
                label={
                  <>
                    <span className="avatar">{initials}</span>
                    <span>
                      {s.user.name}
                      <small>
                        {s.user.role === "Admin"
                          ? "Administrator"
                          : s.user.role}
                      </small>
                    </span>
                  </>
                }
              >
                <button onClick={() => theme(!dark)}>
                  {dark ? <Sun /> : <Moon />}
                  {dark ? "Light" : "Dark"} theme
                </button>
                <button onClick={logout}>
                  <LogOut />
                  Sign out
                </button>
              </Menu>
            </div>
          </header>
          <main>
            {!connected && (
              <div className="reconnect">Reconnecting to live updates…</div>
            )}
            {page === "Dashboard" ? (
              <Dashboard />
            ) : (
              <Records key={page + scope + search} />
            )}
          </main>
        </div>
      </div>
      {popup && (
        <Modal
          key={popup.kind + (popup.action || "")}
          title={popup.title}
          close={() => show(popup.returnTo)}
          wide={["doc", "labels"].includes(popup.kind)}
        >
          {popup.kind === "form" ? (
            <ActionForm popup={popup} />
          ) : popup.kind === "doc" ? (
            <Document popup={popup} />
          ) : popup.kind === "scan" ? (
            <Scan />
          ) : ["label", "labels"].includes(popup.kind) ? (
            <Labels rows={popup.item?.rows || [popup.item]} />
          ) : (
            <Finder alerts={popup.kind === "alerts"} pages={pages} />
          )}
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </Context.Provider>
  );
}
function App() {
  const { data, isLoading, error, refetch } = useQuery<State>({
    queryKey: ["workspace"],
    queryFn: () => api("state"),
    refetchInterval: 30000,
  });
  if (isLoading) return <Loading />;
  if ((error as any)?.status === 401) return <Login />;
  if ((error as any)?.status === 403)
    return <div className="empty">{(error as Error).message}</div>;
  if (!data)
    return (
      <div className="empty">
        Workspace unavailable
        <button className="secondary" onClick={() => refetch()}>
          <RefreshCcw />
          Retry
        </button>
      </div>
    );
  return <Workspace s={data} refresh={refetch} />;
}
const Platform = React.lazy(() => import("./Platform"));
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    {location.pathname.replace(/\/$/, "") === "/platform" ? (
      <React.Suspense fallback={<Loading />}>
        <Platform />
      </React.Suspense>
    ) : (
      <App />
    )}
  </QueryClientProvider>,
);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js");
