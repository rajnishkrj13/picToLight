import { ArrowRight, Check } from "lucide-react";
import { useUI } from "./shared";

export function SetupChecklist() {
  const { s, go, can } = useUI();
  if (!can()) return null;
  const hasModule = (name: string) =>
    !s.tenant.plan?.modules || s.tenant.plan.modules.includes(name);
  const steps = [
    {
      page: "Companies",
      title: "Company",
      complete: !!s.companies.length,
      enabled: true,
    },
    {
      page: "Branches",
      title: "Branch",
      complete: !!s.branches.length,
      enabled: true,
    },
    {
      page: "Warehouses",
      title: "Warehouse",
      complete: !!s.warehouses.length,
      enabled: true,
    },
    {
      page: "Locations",
      title: "Picking bin",
      complete: !!s.bins.length,
      enabled: hasModule("catalog"),
    },
    {
      page: "Categories",
      title: "Product category",
      complete: !!s.categories.length,
      enabled: hasModule("catalog"),
    },
    {
      page: "Products",
      title: "Product",
      complete: !!s.products.length,
      enabled: hasModule("catalog"),
    },
    {
      page: "Inventory",
      title: "Opening stock",
      complete:
        s.balances.some((balance) => balance.physical > 0) ||
        s.movements.some((movement) => movement.action === "Opening"),
      enabled: hasModule("inventory"),
    },
    {
      page: "Users & access",
      title: "Picker account",
      complete: s.users.some(
        (user) =>
          user.role === "Employee" && user.active && user.grant_user?.length,
      ),
      enabled: hasModule("staff"),
    },
    {
      page: "Pick-to-Light",
      title: "Controller mapped to a bin",
      complete: !!s.devices.length,
      enabled: hasModule("hardware") && hasModule("staff"),
    },
  ].filter((step) => step.enabled);
  const next = steps.findIndex((step) => !step.complete);
  if (next < 0) return null;
  return (
    <section className="panel setup-checklist" aria-labelledby="setup-title">
      <div className="paneltop">
        <div>
          <h2 id="setup-title">Warehouse setup</h2>
          <small>
            {steps.filter((step) => step.complete).length} of {steps.length}{" "}
            steps complete
          </small>
        </div>
        <button className="primary" onClick={() => go(steps[next].page)}>
          {steps[next].page}
          <ArrowRight />
        </button>
      </div>
      <ol className="setup-steps">
        {steps.map((step, index) => (
          <li key={step.page}>
            <button
              className="secondary"
              onClick={() => go(step.page)}
              data-complete={step.complete}
              aria-current={index === next ? "step" : undefined}
            >
              {step.complete ? <Check /> : <span>{index + 1}</span>}
              {step.title}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
