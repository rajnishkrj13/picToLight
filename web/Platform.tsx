import { FormEvent, useEffect, useState } from "react";
import {
  Plus,
  LogOut,
  Settings2,
  Building2,
  ShieldCheck,
  CreditCard,
} from "lucide-react";
import { api, Brand, Modal, Status, stamp } from "./shared";

const modules = {
  catalog: "Products and locations",
  inventory: "Inventory and transfers",
  inbound: "Purchasing and receiving",
  outbound: "Sales and dispatch",
  staff: "Employee materials",
  hardware: "Pick-to-Light",
  erp: "ERP integration",
  reports: "Reports",
};
type Module = keyof typeof modules;
type Policy = {
  status: "active" | "trial" | "suspended";
  expires?: string;
  users?: number;
  branches?: number;
  warehouses?: number;
  modules?: Module[];
};
type Workspace = {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  plan: Policy;
  subscriptionPlan?: Pick<
    SubscriptionPlan,
    "id" | "code" | "name" | "durationDays"
  >;
  _count: {
    company_tenant: number;
    warehouse_tenant: number;
    user_tenant: number;
    branch_tenant: number;
  };
};
type SubscriptionPlan = {
  id: string;
  code: string;
  name: string;
  durationDays: number;
  trialDays: number;
  available: boolean;
  entitlements: Omit<Policy, "status" | "expires">;
  price?: { currency: string; minorUnits: number } | null;
};
type State = {
  operator: string;
  workspaces: Workspace[];
  subscriptionPlans: SubscriptionPlan[];
  audit: {
    id: string;
    action: string;
    target: string;
    operator: { login: string };
    createdAt: string;
  }[];
};
const defaults: Policy = { status: "active" };
function formatPrice(price: NonNullable<SubscriptionPlan["price"]>) {
  const formatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: price.currency,
  });
  return formatter.format(
    price.minorUnits / 10 ** formatter.resolvedOptions().maximumFractionDigits!,
  );
}

function PolicyEditor({
  existing,
  onDone,
}: {
  existing?: Workspace;
  onDone: () => Promise<void>;
}) {
  const initial = existing?.plan || defaults;
  const [selected, setSelected] = useState<Module[]>(
    initial.modules || (Object.keys(modules) as Module[]),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) || "");
    const policy: Policy = {
      status: value("status") as Policy["status"],
      expires: value("expires") || undefined,
      modules: selected,
    };
    for (const key of ["users", "branches", "warehouses"] as const) {
      const limit = value(key);
      if (limit) policy[key] = Number(limit);
    }
    setSaving(true);
    setError("");
    try {
      await api(
        existing
          ? "platform/workspaces/" + existing.id + "/policy"
          : "platform/workspaces",
        existing
          ? policy
          : {
              name: value("name"),
              code: value("code").toUpperCase(),
              adminLogin: value("adminLogin"),
              adminPassword: value("adminPassword"),
              policy,
            },
      );
      await onDone();
    } catch (failure: any) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="body" onSubmit={submit}>
      <div className="formgrid">
        {!existing && (
          <>
            <label>
              Company name
              <input name="name" required maxLength={120} />
            </label>
            <label>
              Workspace code
              <input
                name="code"
                required
                pattern="[A-Za-z0-9._-]+"
                maxLength={48}
              />
            </label>
            <label>
              Administrator username
              <input name="adminLogin" defaultValue="admin" required />
            </label>
            <label>
              Administrator password
              <input
                name="adminPassword"
                type="password"
                minLength={16}
                maxLength={200}
                required
                autoComplete="new-password"
              />
            </label>
          </>
        )}
        <label>
          Workspace status
          <select name="status" defaultValue={initial.status}>
            <option value="active">Active</option>
            <option value="trial">Trial</option>
            <option value="suspended">Suspended</option>
          </select>
        </label>
        <label>
          Access expires
          <input type="date" name="expires" defaultValue={initial.expires} />
        </label>
        <label>
          User limit
          <input
            type="number"
            name="users"
            min="1"
            placeholder="Unlimited"
            defaultValue={initial.users}
          />
        </label>
        <label>
          Branch limit
          <input
            type="number"
            name="branches"
            min="1"
            placeholder="Unlimited"
            defaultValue={initial.branches}
          />
        </label>
        <label>
          Warehouse limit
          <input
            type="number"
            name="warehouses"
            min="1"
            placeholder="Unlimited"
            defaultValue={initial.warehouses}
          />
        </label>
      </div>
      <fieldset className="platform-flags">
        <legend>Enabled features</legend>
        {(Object.entries(modules) as [Module, string][]).map(([key, name]) => (
          <label key={key} className="tick">
            <input
              type="checkbox"
              checked={selected.includes(key)}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? [...selected, key]
                    : selected.filter((value) => value !== key),
                )
              }
            />
            {name}
          </label>
        ))}
      </fieldset>
      <p>
        Suspending a workspace ends its active sessions. Existing warehouse
        records are retained.
      </p>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="formfoot">
        <button className="primary" disabled={saving}>
          {saving ? "Saving…" : existing ? "Save controls" : "Create workspace"}
        </button>
      </div>
    </form>
  );
}

function PlanEditor({
  template,
  onDone,
}: {
  template?: SubscriptionPlan;
  onDone: () => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Module[]>(
    template?.entitlements.modules || (Object.keys(modules) as Module[]),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const currency = String(data.get("currency") || "")
      .trim()
      .toUpperCase();
    const priceValue = String(data.get("minorUnits") || "").trim();
    if ((currency && !priceValue) || (!currency && priceValue)) {
      setError("Enter both a currency and a price, or leave both blank.");
      return;
    }
    const entitlements: SubscriptionPlan["entitlements"] = {
      modules: selected,
    };
    for (const key of ["users", "branches", "warehouses"] as const) {
      if (data.get(key)) entitlements[key] = Number(data.get(key));
    }
    setSaving(true);
    setError("");
    try {
      await api(
        "platform/subscription-plans" + (template ? "/" + template.id : ""),
        {
          ...(!template && { code: String(data.get("code")).toUpperCase() }),
          name: data.get("name"),
          durationDays: Number(data.get("durationDays")),
          trialDays: Number(data.get("trialDays")),
          available: data.has("available"),
          entitlements,
          ...(currency && {
            price: { currency, minorUnits: Number(priceValue) },
          }),
        },
      );
      await onDone();
    } catch (failure: any) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="body" onSubmit={submit}>
      <div className="formgrid">
        <label>
          Plan name
          <input
            name="name"
            required
            maxLength={120}
            defaultValue={template?.name}
          />
        </label>
        {!template && (
          <label>
            Plan code
            <input
              name="code"
              required
              pattern="[A-Za-z0-9._-]+"
              maxLength={48}
            />
          </label>
        )}
        <label>
          Term in days
          <input
            name="durationDays"
            type="number"
            min="1"
            max="3650"
            required
            defaultValue={template?.durationDays ?? 30}
          />
        </label>
        <label>
          Trial in days
          <input
            name="trialDays"
            type="number"
            min="0"
            max="365"
            required
            defaultValue={template?.trialDays ?? 0}
          />
        </label>
        <label>
          Price currency
          <input
            name="currency"
            pattern="[A-Za-z]{3}"
            maxLength={3}
            placeholder="USD"
            defaultValue={template?.price?.currency}
          />
        </label>
        <label>
          Price in minor units
          <input
            name="minorUnits"
            type="number"
            min="0"
            max="2147483647"
            placeholder="Optional"
            defaultValue={template?.price?.minorUnits}
          />
        </label>
        {(["users", "branches", "warehouses"] as const).map((key) => (
          <label key={key}>
            {key === "users"
              ? "User limit"
              : key === "branches"
                ? "Branch limit"
                : "Warehouse limit"}
            <input
              name={key}
              type="number"
              min="1"
              placeholder="Unlimited"
              defaultValue={template?.entitlements[key]}
            />
          </label>
        ))}
      </div>
      <label className="tick">
        <input
          name="available"
          type="checkbox"
          defaultChecked={template?.available ?? true}
        />
        Available for assignment and renewal
      </label>
      <fieldset className="platform-flags">
        <legend>Included features</legend>
        {(Object.entries(modules) as [Module, string][]).map(([key, name]) => (
          <label key={key} className="tick">
            <input
              type="checkbox"
              checked={selected.includes(key)}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? [...selected, key]
                    : selected.filter((value) => value !== key),
                )
              }
            />
            {name}
          </label>
        ))}
      </fieldset>
      <p>
        For example, enter 2900 for USD 29.00. Prices are for reference. Plan
        edits apply to new assignments.
      </p>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="formfoot">
        <button className="primary" disabled={saving}>
          {saving ? "Saving…" : "Save plan"}
        </button>
      </div>
    </form>
  );
}

function SubscriptionEditor({
  workspace,
  plans,
  onDone,
}: {
  workspace: Workspace;
  plans: SubscriptionPlan[];
  onDone: () => Promise<void>;
}) {
  const active = plans.filter((plan) => plan.available);
  const [planId, setPlan] = useState(
    active.find((plan) => plan.id === workspace.subscriptionPlan?.id)?.id || "",
  );
  const [trial, setTrial] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const selected = active.find((plan) => plan.id === planId);
  const current = active.find(
    (plan) => plan.id === workspace.subscriptionPlan?.id,
  );
  async function save(action: "assign" | "renew") {
    setSaving(true);
    setError("");
    try {
      await api("platform/workspaces/" + workspace.id + "/subscription", {
        action,
        expectedExpiry: workspace.plan.expires || null,
        ...(action === "assign" && { planId, trial }),
      });
      await onDone();
    } catch (failure: any) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="body"
      onSubmit={(event) => {
        event.preventDefault();
        void save("assign");
      }}
    >
      <p>
        Current plan{" "}
        <strong>{workspace.subscriptionPlan?.name || "Custom"}</strong>
        {workspace.plan.expires
          ? " · Expires " + workspace.plan.expires
          : " · No expiry"}
      </p>
      <label>
        Plan to assign
        <select
          required
          value={planId}
          onChange={(event) => {
            setPlan(event.target.value);
            setTrial(false);
          }}
        >
          <option value="">Select a subscription plan</option>
          {active.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name} · {plan.durationDays} days
            </option>
          ))}
        </select>
      </label>
      {!!selected?.trialDays && (
        <label className="tick">
          <input
            type="checkbox"
            checked={trial}
            onChange={(event) => setTrial(event.target.checked)}
          />
          Start a {selected.trialDays}-day trial
        </label>
      )}
      {selected && (
        <p>
          Assigning starts a new term today and applies the selected plan’s
          features and limits.
        </p>
      )}
      {current && (
        <p>
          Renewing adds {current.durationDays} days to the current term or
          starts a new term if it has expired. Workspace feature overrides are
          retained.
        </p>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="formfoot">
        {current && (
          <button
            type="button"
            className="secondary"
            disabled={saving}
            onClick={() => void save("renew")}
          >
            Renew current plan
          </button>
        )}
        <button className="primary" disabled={!selected || saving}>
          {saving ? "Saving…" : "Assign plan"}
        </button>
      </div>
    </form>
  );
}

export default function Platform() {
  const [state, setState] = useState<State>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, edit] = useState<Workspace | "new">();
  const [planEditing, editPlan] = useState<SubscriptionPlan | "new">();
  const [subscription, manageSubscription] = useState<Workspace>();
  const [page, setPage] = useState<"workspaces" | "plans">("workspaces");
  const [search, setSearch] = useState("");
  async function refresh() {
    try {
      setState(await api("platform/workspaces"));
      setError("");
    } catch (failure: any) {
      setState(undefined);
      if (failure.status !== 401) setError(failure.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      await api("platform/login", {
        login: form.get("login"),
        password: form.get("password"),
        otp: form.get("otp") || undefined,
      });
      await refresh();
    } catch (failure: any) {
      setError(failure.message);
    }
  }
  if (loading) return <div className="empty">Loading platform console…</div>;
  if (!state)
    return (
      <div className="platform-login">
        <form className="panel body" onSubmit={signIn}>
          <Brand />
          <h1>Super Admin sign-in</h1>
          <label>
            Username
            <input name="login" autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            Authenticator code if enabled
            <input
              name="otp"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
            />
          </label>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <button className="primary">Sign in</button>
          <a className="link" href="/">
            Warehouse sign-in
          </a>
        </form>
      </div>
    );
  const items = state.workspaces.filter((workspace) =>
    (workspace.name + " " + workspace.code)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <div className="platform">
      <header>
        <Brand />
        <div className="topright">
          <ShieldCheck size={18} />
          <span>{state.operator}</span>
          <button
            className="secondary"
            onClick={async () => {
              try {
                await api("platform/logout", {});
                setState(undefined);
              } catch (failure: any) {
                setError(failure.message);
              }
            }}
          >
            <LogOut />
            Sign out
          </button>
        </div>
      </header>
      <main>
        <div className="tools" style={{ marginBottom: 18 }}>
          <button
            className={page === "workspaces" ? "primary" : "secondary"}
            onClick={() => setPage("workspaces")}
          >
            Company workspaces
          </button>
          <button
            className={page === "plans" ? "primary" : "secondary"}
            onClick={() => setPage("plans")}
          >
            Subscription plans
          </button>
        </div>
        {page === "plans" ? (
          <>
            <div className="pagehead">
              <div>
                <h1>Subscription plans</h1>
                <p>
                  Set term lengths, trial periods, limits, and included
                  features.
                </p>
              </div>
              <button className="primary" onClick={() => editPlan("new")}>
                <Plus />
                New plan
              </button>
            </div>
            <section className="panel">
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Plan",
                        "Term",
                        "Trial",
                        "Price",
                        "User limit",
                        "Warehouse limit",
                        "Features",
                        "Status",
                        "",
                      ].map((title, index) => (
                        <th key={index}>{title}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {state.subscriptionPlans.map((plan) => (
                      <tr key={plan.id}>
                        <td>
                          <b>{plan.name}</b>
                          <small>{plan.code}</small>
                        </td>
                        <td>{plan.durationDays} days</td>
                        <td>
                          {plan.trialDays ? plan.trialDays + " days" : "—"}
                        </td>
                        <td>{plan.price ? formatPrice(plan.price) : "—"}</td>
                        <td>{plan.entitlements.users || "Unlimited"}</td>
                        <td>{plan.entitlements.warehouses || "Unlimited"}</td>
                        <td>
                          {plan.entitlements.modules?.length ??
                            Object.keys(modules).length}{" "}
                          included
                        </td>
                        <td>
                          <Status
                            value={plan.available ? "Active" : "Unavailable"}
                          />
                        </td>
                        <td>
                          <button
                            className="secondary"
                            onClick={() => editPlan(plan)}
                          >
                            <Settings2 />
                            Edit plan
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : (
          <>
            <div className="pagehead">
              <div>
                <h1>Company workspaces</h1>
                <p>
                  Manage company access, enabled features, and workspace limits.
                </p>
              </div>
              <button className="primary" onClick={() => edit("new")}>
                <Plus />
                New workspace
              </button>
            </div>
            {error && <div className="error">{error}</div>}
            <section className="panel">
              <div className="tabletools">
                <label>
                  Find a company
                  <input
                    placeholder="Search by name or code"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Workspace",
                        "Status",
                        "Companies",
                        "Branches",
                        "Warehouses",
                        "Users",
                        "Features",
                        "Subscription",
                        "Expires",
                        "",
                      ].map((column, index) => (
                        <th key={index}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((workspace) => (
                      <tr key={workspace.id}>
                        <td>
                          <div className="cell">
                            <span className="tile green">
                              <Building2 />
                            </span>
                            <div>
                              <b>{workspace.name}</b>
                              <small>{workspace.code}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <Status
                            value={
                              workspace.plan.expires &&
                              workspace.plan.expires <
                                new Date().toISOString().slice(0, 10)
                                ? "Expired"
                                : workspace.plan.status === "active"
                                  ? "Active"
                                  : workspace.plan.status === "trial"
                                    ? "Trial"
                                    : "Suspended"
                            }
                          />
                        </td>
                        <td>{workspace._count.company_tenant}</td>
                        <td>
                          {workspace._count.branch_tenant}
                          {workspace.plan.branches
                            ? " / " + workspace.plan.branches
                            : ""}
                        </td>
                        <td>
                          {workspace._count.warehouse_tenant}
                          {workspace.plan.warehouses
                            ? " / " + workspace.plan.warehouses
                            : ""}
                        </td>
                        <td>
                          {workspace._count.user_tenant}
                          {workspace.plan.users
                            ? " / " + workspace.plan.users
                            : ""}
                        </td>
                        <td>
                          {workspace.plan.modules?.length ??
                            Object.keys(modules).length}{" "}
                          enabled
                        </td>
                        <td>{workspace.subscriptionPlan?.name || "Custom"}</td>
                        <td>{workspace.plan.expires || "—"}</td>
                        <td>
                          <div className="tools">
                            <button
                              className="secondary"
                              onClick={() => manageSubscription(workspace)}
                            >
                              <CreditCard />
                              Subscription
                            </button>
                            <button
                              className="secondary"
                              onClick={() => edit(workspace)}
                            >
                              <Settings2 />
                              Feature controls
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!items.length && (
                <div className="empty">No matching workspaces</div>
              )}
            </section>
          </>
        )}
        <section className="panel platform-history">
          <div className="paneltop">
            <h2>Platform activity</h2>
          </div>
          {!state.audit.length ? (
            <div className="empty">No workspace changes yet</div>
          ) : (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Workspace or plan</th>
                    <th>Operator</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {state.audit.map((row) => (
                    <tr key={row.id}>
                      <td>{row.action}</td>
                      <td>{row.target}</td>
                      <td>{row.operator.login}</td>
                      <td>{stamp(row.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
      {editing && (
        <Modal
          title={
            editing === "new"
              ? "New company workspace"
              : editing.name + " feature controls"
          }
          close={() => edit(undefined)}
        >
          <PolicyEditor
            existing={editing === "new" ? undefined : editing}
            onDone={async () => {
              await refresh();
              edit(undefined);
            }}
          />
        </Modal>
      )}
      {planEditing && (
        <Modal
          title={
            planEditing === "new"
              ? "New subscription plan"
              : "Edit " + planEditing.name
          }
          close={() => editPlan(undefined)}
        >
          <PlanEditor
            template={planEditing === "new" ? undefined : planEditing}
            onDone={async () => {
              await refresh();
              editPlan(undefined);
            }}
          />
        </Modal>
      )}
      {subscription && (
        <Modal
          title={subscription.name + " subscription"}
          close={() => manageSubscription(undefined)}
        >
          <SubscriptionEditor
            workspace={subscription}
            plans={state.subscriptionPlans}
            onDone={async () => {
              await refresh();
              manageSubscription(undefined);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
