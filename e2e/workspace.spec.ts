import { test, expect } from "@playwright/test";
import "dotenv/config";
test("Sign in, search inventory, browse master, QR, requests, permissions and mobile navigation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByText("Workspace code")).toBeVisible();
  await page.screenshot({ path: ".local/signin.png" });
  await page.getByLabel("Workspace code").fill("ATLAS");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Warehouse overview")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: ".local/overview.png" });
  await page.getByRole("button", { name: "Products", exact: true }).click();
  await page.getByPlaceholder("Search products").fill("M8 Hex");
  await page.getByText("M8 Hex Bolt", { exact: true }).click();
  await expect(page.getByAltText("QR")).toBeVisible();
  await page.screenshot({ path: ".local/printing.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Materials", exact: true }).click();
  await page.getByText("M8 Hex Bolt", { exact: true }).first().click();
  await expect(
    page.getByRole("button", { name: "Approve & allocate" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Approve & allocate" }).click();
  await expect(page.getByText(/requested/).first()).toBeVisible();
  await page.screenshot({ path: ".local/approval.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () => document.querySelector("aside")!.getBoundingClientRect().right <= 0,
  );
  await page.screenshot({ path: ".local/mobile.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.getByRole("button", { name: "Inbound", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Inbound" })).toBeVisible();
  expect(errors).toEqual([]);
});
import { PrismaClient } from "@prisma/client";
import { randomUUID, scryptSync } from "node:crypto";
test("Browser | approve and collect by scan, then follow a multi-bin route with a shortage", async ({
  page,
}) => {
  if (process.env.NODE_ENV === "production")
    throw Error("Development tests only");
  const db = new PrismaClient();
  const code = "UI" + randomUUID().slice(0, 8).toUpperCase();
  const password = randomUUID(),
    salt = randomUUID();
  try {
    await db.tenant.create({
      data: {
        name: "Browser acceptance test",
        code,
        user_tenant: {
          create: {
            login: "admin",
            role: "Admin",
            name: "Test admin",
            hash: salt + "." + scryptSync(password, salt, 64).toString("hex"),
          },
        },
      },
    });
  } finally {
    await db.$disconnect();
  }
  const post = async (name: string, data: any) => {
    const r = await page.request.post("/api/v1/" + name, {
      data,
      headers: { "Idempotency-Key": randomUUID() },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    return r.json();
  };
  const login = (login: string) =>
    post("auth/login", { login, password, tenant: code });
  await login("admin");
  const company = await post("companies", { code: "Co", name: "Company" });
  const branch = await post("branches", {
    code: "Br",
    name: "Branch",
    companyId: company.id,
  });
  const warehouse = await post("warehouses", {
    code: "WH",
    name: "Workshop",
    branchId: branch.id,
  });
  const user = await post("users", {
    role: "Employee",
    sites: [warehouse.id],
    name: "Recipient",
    login: "employee",
    password,
  });
  const bin = await post("bins", {
    warehouseId: warehouse.id,
    code: "T1",
    zone: "A",
    capacity: 50,
  });
  const category = await post("categories", { name: "Parts" });
  const item = await post("products", {
    categoryId: category.id,
    name: "Bolt",
    unit: "pcs",
  });
  await post("opening", { binId: bin.id, productId: item.id, quantity: 20 });
  const req = await post("requests", {
    employeeId: user.id,
    warehouseId: warehouse.id,
    lines: [{ productId: item.id, quantity: 5 }],
    note: "Assembly",
  });
  await page.goto("/");
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Materials");
  await page.getByText(req.number).click();
  await click("Approve & allocate");
  await click("Confirm");
  await expect(
    page.getByRole("table").getByText("Reserved", { exact: true }),
  ).toBeVisible();
  const state = async () => (await page.request.get("/api/v1/state")).json();
  const b = (await state()).balances[0];
  expect(b.physical - b.reserved).toEqual(15);
  await post("auth/logout", {});
  await login("employee");
  await page.reload();
  await expect(page.getByText("My materials")).toBeVisible();
  await expect(page.getByText("Users & access")).toHaveCount(0);
  await page.getByText(req.number).click();
  await click("Scan & issue");
  const scans = page.getByPlaceholder("Scan or enter code");
  await scans.first().fill(bin.id);
  await scans.last().fill(item.barcode);
  await click("Confirm");
  await expect(
    page.getByRole("dialog").getByText("Completed", { exact: true }),
  ).toBeVisible();
  const result = await state();
  expect(result.balances[0].physical).toBe(15);
  expect(result.balances[0].reserved).toBe(0);
  expect(result.documents[0].line_document[0].processed).toBe(5);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await click("Material ledger");
  await expect(
    page.getByText("Recipient", { exact: true }).first(),
  ).toBeVisible();

  await post("auth/logout", {});
  await login("admin");
  const createBin = (code: string) =>
    post("bins", { warehouseId: warehouse.id, code, zone: "A", capacity: 50 });
  const binTen = await createBin("T10");
  const binTwo = await createBin("T2");
  await post("opening", { binId: binTen.id, productId: item.id, quantity: 4 });
  await post("opening", { binId: binTwo.id, productId: item.id, quantity: 3 });
  const multi = await post("requests", {
    employeeId: user.id,
    warehouseId: warehouse.id,
    lines: [{ productId: item.id, quantity: 22 }],
    note: "Multi-bin collection",
  });
  await post("approve", {
    id: multi.id,
    lines: [{ lineId: multi.line_document[0].id, quantity: 22 }],
  });
  await post("auth/logout", {});
  await login("employee");
  await page.reload();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "My picks", exact: true })
    .click();
  await page.getByRole("row").filter({ hasText: multi.number }).click();
  const guide = page.getByRole("region", { name: "Guided picking" });
  const currentBin = guide.locator(".guided-bin").getByRole("heading");
  await expect(currentBin).toHaveText("T1");
  await click("Skip for now");
  await expect(currentBin).toHaveText("T2");
  await click("Scan & issue");
  await click("Cancel");
  await expect(currentBin).toHaveText("T2");
  const collect = async (binId: string, quantity: number) => {
    await click("Scan & issue");
    await scans.first().fill(binId);
    await scans.last().fill(item.barcode);
    await page.getByLabel("Quantity", { exact: true }).fill(String(quantity));
    await click("Confirm");
  };
  await collect(binTwo.id, 2);
  await expect(currentBin).toHaveText("T2");
  await expect(guide.getByText("1 pcs · Bolt")).toBeVisible();
  await click("Report shortage");
  await page.getByLabel("Reason").fill("One unit missing at the bin");
  await click("Confirm");
  await expect(currentBin).toHaveText("T10");
  const afterShortage = await state();
  const at = (snapshot: any, binId: string) =>
    snapshot.balances.find((balance: any) => balance.binId === binId);
  expect(at(afterShortage, binTwo.id)).toMatchObject({
    physical: 1,
    reserved: 0,
  });
  expect(at(afterShortage, binTen.id)).toMatchObject({
    physical: 4,
    reserved: 4,
  });
  expect(at(afterShortage, bin.id)).toMatchObject({
    physical: 15,
    reserved: 15,
  });
  await collect(binTen.id, 4);
  await expect(currentBin).toHaveText("T1");
  await collect(bin.id, 15);
  await expect(
    page.getByRole("dialog").getByText("Completed", { exact: true }),
  ).toBeVisible();
  const final = await state();
  expect(
    final.documents.find((doc: any) => doc.id === multi.id).line_document[0]
      .processed,
  ).toBe(21);
  expect(final.balances.every((balance: any) => balance.reserved === 0)).toBe(
    true,
  );
});
