import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID, scryptSync } from "node:crypto";
import "dotenv/config";

test("Super Admin creates a company and a subscription plan, assigns a trial and renews it", async ({
  page,
}) => {
  if (process.env.NODE_ENV === "production")
    throw Error("Development tests only");
  const db = new PrismaClient();
  const key = randomUUID().slice(0, 8).toUpperCase();
  const operator = "qa-" + key.toLowerCase();
  const password = randomUUID();
  const salt = randomUUID();
  try {
    await db.platformOperator.create({
      data: {
        login: operator,
        hash: salt + "." + scryptSync(password, salt, 64).toString("hex"),
      },
    });
  } finally {
    await db.$disconnect();
  }
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const workspace = "QA " + key;
  const code = "QA-" + key;
  const plan = "QA Plan " + key;
  await page.goto("/platform");
  await page.getByLabel("Username").fill(operator);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  await expect(
    page.getByRole("heading", { name: "Company workspaces" }),
  ).toBeVisible();
  await button("New workspace").click();
  await page.getByLabel("Company name").fill(workspace);
  await page.getByLabel("Workspace code").fill(code);
  await page.getByLabel("Administrator password").fill(password);
  await button("Create workspace").click();
  await expect(
    page.getByRole("row").filter({ hasText: workspace }),
  ).toHaveCount(1);
  await button("Subscription plans").click();
  await button("New plan").click();
  await page.getByLabel("Plan name").fill(plan);
  await page.getByLabel("Plan code").fill("PLAN-" + key);
  await page.getByLabel("Trial in days").fill("7");
  await page.getByLabel("User limit").fill("2");
  await page.getByLabel("Warehouse limit").fill("1");
  await page.getByLabel("ERP integration", { exact: true }).uncheck();
  await button("Save plan").click();
  await expect(page.getByRole("row").filter({ hasText: plan })).toContainText(
    "7 included",
  );
  await button("Company workspaces").click();
  const row = page.getByRole("row").filter({ hasText: workspace });
  await row.getByRole("button", { name: "Subscription", exact: true }).click();
  await page
    .getByLabel("Plan to assign")
    .selectOption({ label: plan + " · 30 days" });
  await page.getByRole("checkbox", { name: "Start a 7-day trial" }).check();
  await button("Assign plan").click();
  await expect(row).toContainText("Trial");
  await expect(row).toContainText(plan);
  await row.getByRole("button", { name: "Subscription", exact: true }).click();
  await button("Renew current plan").click();
  await expect(row).toContainText("Active");
  await expect(
    page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: code, exact: true }) })
      .getByRole("cell", { name: "Renewed subscription", exact: true }),
  ).toBeVisible();
  await button("Sign out").click();
  await page.getByRole("link", { name: "Warehouse sign-in" }).click();
  await page.getByLabel("Workspace code").fill(code);
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  await expect(
    page.getByRole("heading", { name: "Warehouse setup" }),
  ).toBeVisible();
  await expect(button("ERP integration")).toHaveCount(0);
  await expect(
    page
      .locator(".setup-checklist")
      .getByRole("button", { name: "Branches", exact: true }),
  ).toBeVisible();
});
