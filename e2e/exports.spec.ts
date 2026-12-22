import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Workbook } from "exceljs";
import { randomUUID } from "node:crypto";
import "dotenv/config";

test("Product CSV and XLSX import and export, QR lookup and browser print", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Workspace code").fill("ATLAS");
  await page.getByLabel("Username").fill("admin");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Warehouse overview" }),
  ).toBeVisible();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Products").click();
  await page.getByPlaceholder("Search products").fill("M8 Hex");
  await expect(
    page.getByRole("table").getByText("M8 Hex Bolt", { exact: true }),
  ).toBeVisible();
  await button("Export").click();
  const csvReady = page.waitForEvent("download");
  await button("CSV file").click();
  const csv = await csvReady;
  expect(csv.suggestedFilename()).toBe("Products.csv");
  const csvText = await readFile((await csv.path())!, "utf8");
  expect(csvText).toContain("M8 Hex Bolt");
  expect(csvText.trim().split(/\r?\n/)).toHaveLength(2);
  await button("Export").click();
  const xlsxReady = page.waitForEvent("download");
  await button("Excel workbook").click();
  const xlsx = await xlsxReady;
  expect(xlsx.suggestedFilename()).toBe("Products.xlsx");
  const workbook = new Workbook();
  await workbook.xlsx.readFile((await xlsx.path())!);
  expect(workbook.getWorksheet("Report")!.getCell("A2").value).toBe(
    "M8 Hex Bolt",
  );
  const data = await (await page.request.get("/api/v1/state")).json();
  const bolt = data.products.find(
    (product: { name: string }) => product.name === "M8 Hex Bolt",
  );
  await button("Scan code").click();
  await page.getByPlaceholder("Scan or enter code").fill(bolt.barcode);
  await button("Look up code").click();
  await expect(
    page.getByRole("dialog").getByText("M8 Hex Bolt", { exact: true }),
  ).toBeVisible();
  await expect(page.getByAltText("QR")).toHaveAttribute(
    "src",
    /^data:image\/png/,
  );
  const pdf = await page.pdf({ format: "A4" });
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  expect(pdf.length).toBeGreaterThan(2500);
  await button("Close").click();
  const category = data.categories.find(
    (item: { id: string }) => item.id === bolt.categoryId,
  ).name;
  const key = randomUUID().slice(0, 8).toUpperCase();
  const csvProduct = "CSV test " + key;
  const xlsxProduct = "Excel test " + key;
  const sheetFile = new Workbook();
  sheetFile.addWorksheet("Products").addRows([
    ["name", "sku", "category", "unit", "minimum"],
    [xlsxProduct, "XLSX-" + key, category, "pcs", 1],
  ]);
  for (const file of [
    {
      name: "products.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `name,sku,category,unit,minimum\n${csvProduct},CSV-${key},${category},pcs,1\n`,
      ),
      product: csvProduct,
    },
    {
      name: "products.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(await sheetFile.xlsx.writeBuffer()),
      product: xlsxProduct,
    },
  ]) {
    await button("Import").click();
    await page.getByRole("dialog").locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.buffer,
    });
    await expect(
      page.getByText("1 products ready for validation"),
    ).toBeVisible();
    await button("Confirm").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByPlaceholder("Search products").fill(file.product);
    await expect(
      page.getByRole("table").getByText(file.product, { exact: true }),
    ).toBeVisible();
  }
});
