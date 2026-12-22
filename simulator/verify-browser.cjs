const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { chromium } = require("playwright");

async function verify() {
  const config = JSON.parse(readFileSync(".local/picklab.json", "utf8"));
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const context = await browser.newContext();
    const warehouse = await context.newPage();
    const simulator = await context.newPage();
    await warehouse.goto("http://127.0.0.1:4180/");
    await warehouse.getByLabel("Workspace code").fill("PICKLAB");
    await warehouse.getByLabel("Username").fill("picker");
    await warehouse
      .getByLabel("Password", { exact: true })
      .fill(config.pickerPassword);
    await warehouse
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await warehouse.getByRole("heading", { name: "My materials" }).waitFor();
    const api = "http://127.0.0.1:4180/api/v1/";
    const state = async () => (await context.request.get(api + "state")).json();
    const count = (data) =>
      data.balances.find(
        (item) =>
          item.productId === config.productId && item.status === "Available",
      ).physical;
    const before = await state();
    const response = await context.request.post(api + "requests", {
      headers: { "Idempotency-Key": randomUUID() },
      data: {
        warehouseId: config.warehouseId,
        employeeId: before.user.id,
        note: "Guided pick verification",
        lines: [{ productId: config.productId, quantity: 1 }],
      },
    });
    assert.equal(response.status(), 201);
    const request = await response.json();
    await warehouse
      .getByRole("button", { name: "My picks", exact: true })
      .last()
      .click();
    await warehouse.getByText(request.number, { exact: true }).click();
    const link = warehouse.getByRole("link", { name: "Open simulator" });
    assert.equal(await link.getAttribute("href"), "http://127.0.0.1:4181/");
    await simulator.goto(await link.getAttribute("href"));
    const startLight = async (label) => {
      await warehouse.getByRole("button", { name: label, exact: true }).click();
      await warehouse
        .getByRole("button", { name: "Confirm", exact: true })
        .click();
      await warehouse
        .getByText("Lamp on · waiting for confirmation", { exact: true })
        .waitFor({ timeout: 17000 });
      await simulator.getByText("0001", { exact: true }).waitFor();
    };
    await startLight("Light bin");
    await simulator
      .getByRole("button", { name: "Report pick failure" })
      .click();
    await warehouse.getByText("Pick failed", { exact: true }).waitFor();
    assert.equal(count(await state()), count(before));
    assert.equal(
      await warehouse
        .getByRole("button", { name: "Pick exceptions", exact: true })
        .count(),
      0,
    );
    const adminContext = await browser.newContext();
    const adminLogin = await adminContext.request.post(api + "auth/login", {
      data: {
        tenant: "PICKLAB",
        login: "admin",
        password: config.adminPassword,
      },
    });
    assert.equal(adminLogin.status(), 200);
    const admin = await adminContext.newPage();
    await admin.goto("http://127.0.0.1:4180/");
    await admin.getByRole("button", { name: "Materials", exact: true }).click();
    await admin
      .getByRole("button", { name: "Pick exceptions", exact: true })
      .click();
    const exception = admin
      .getByRole("row")
      .filter({ hasText: request.number });
    await exception
      .getByText("Device declined command", { exact: true })
      .waitFor();
    await startLight("Retry light");
    await simulator.getByRole("button", { name: "Confirm pick" }).click();
    await warehouse
      .getByText("1 issued by Pick-to-Light.", { exact: true })
      .waitFor();
    await simulator
      .getByText("Stock updated · 1 issued · BOLT-M8", { exact: true })
      .waitFor();
    assert.equal(count(await state()), count(before) - 1);
    await exception.waitFor({ state: "hidden" });
    await adminContext.close();
    console.log(
      "Guided browser flow passed: My picks, simulator link, live lamp, exception queue, retry, stock update, and exception cleared.",
    );
  } finally {
    await browser.close();
  }
}

verify().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
