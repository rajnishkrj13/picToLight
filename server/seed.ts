import "./app";
import { db, lock, passwordHash, execute, Context, sha } from "./core";
import { bucket, postStock } from "./inventory";
import { randomUUID } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
async function seed() {
  const password = process.env.DEMO_PASSWORD;
  if (
    !password ||
    password.length < 12 ||
    process.env.NODE_ENV === "production"
  )
    throw Error("Development only. Set DEMO_PASSWORD (12+ characters).");
  if (await db.tenant.findFirst({ where: { code: "ATLAS" } }))
    return console.log("ATLAS already exists. No changes.");
  await db.$transaction(
    async (t) => {
      const tenant = await t.tenant.create({
        data: {
          code: "ATLAS",
          name: "Atlas Industries",
          settings: { autoLimit: 0, reservationHours: 48, skuPrefix: "ATL" },
        },
      });
      const tenantId = tenant.id;
      await lock(t, tenantId);
      const user = await t.user.create({
        data: {
          tenantId,
          name: "Arjun Mehta",
          role: "Admin",
          login: "admin",
          department: "Operations",
          hash: await passwordHash(password),
        },
      });
      const c: Context = {
        t,
        tenantId,
        user,
        sites: [],
        key: "",
        sessionId: "",
      };
      const run = async (name: string, data: any) => {
        c.warehouseId = undefined;
        c.documentId = undefined;
        c.key = randomUUID();
        return (await execute(c, name, data)) as any;
      };
      const company = await run("companies", {
        name: "Atlas Industries",
        code: "ATL",
      });
      const bins: any[] = [],
        sites: any[] = [];
      for (const [code, name, branch] of [
        ["WH01", "Central Warehouse", "Pune"],
        ["WH02", "Assembly Store", "Chakan"],
        ["WH03", "Distribution Hub", "Mumbai"],
      ]) {
        const b = await run("branches", {
          companyId: company.id,
          name: branch,
          code: branch.toUpperCase(),
        });
        const w = await run("warehouses", { branchId: b.id, name, code });
        sites.push(w);
        c.sites.push(w.id);
        for (let i = 0; i < 10; i++) {
          const zone = "ABCDE"[Math.floor(i / 2)];
          bins.push(
            await run("bins", {
              warehouseId: w.id,
              code: zone + "-0" + ((i % 2) + 1) + "-01",
              zone,
              aisle: "01",
              rack: "0" + ((i % 2) + 1),
              shelf: "01",
              kind: i === 9 ? "Reserve" : "Picking",
              capacity: 10000,
            }),
          );
        }
      }
      const users = [];
      for (const [name, department, role] of [
        ["Priya Sharma", "Production", "Employee"],
        ["Rohan Patel", "Assembly", "Employee"],
        ["Nisha Gupta", "Stores", "Storekeeper"],
        ["Vikram Rao", "Maintenance", "Employee"],
      ]) {
        users.push(
          await run("users", {
            login: name.split(" ")[0].toLowerCase(),
            name,
            role,
            department,
            password,
            sites: c.sites,
          }),
        );
      }
      const supplier = await run("parties", {
        name: "Apex Components",
        kind: "Supplier",
      });
      const customer = await run("parties", {
        name: "Vertex Engineering",
        kind: "Customer",
      });
      const groups = [
        "Fasteners",
        "Electrical",
        "Consumables",
        "Spare parts",
        "Tools",
      ];
      const cats = [];
      for (const name of groups) cats.push(await run("categories", { name }));
      const products = [];
      const names = [
        [
          "M8 Hex Bolt",
          "M10 Hex Nut",
          "Flat Washer M6",
          "Socket Head Screw",
          "Lock Nut M12",
          "Anchor Bolt M16",
        ],
        [
          "Copper Wire 2.5 mm",
          "Power Relay 24V",
          "Terminal Block",
          "Proximity Sensor",
          "LED Indicator",
          "Cable Lug 6 mm",
        ],
        [
          "Safety Gloves",
          "Insulation Tape",
          "Cable Ties 200 mm",
          "Grinding Disc",
          "Cotton Wipes",
          "Packing Film",
        ],
        [
          "Ball Bearing 6204",
          "V-Belt A42",
          "Oil Seal 25 mm",
          "Air Filter",
          "Hydraulic Valve",
          "Rubber Gasket",
        ],
        [
          "Combination Spanner",
          "Drill Bit 8 mm",
          "Torque Wrench",
          "Allen Key Set",
          "Steel Rule",
          "Screwdriver Set",
        ],
      ];
      const volumes = [1770, 1210, 910, 605, 285];
      for (let group = 0; group < 5; group++)
        for (let k = 0; k < 6; k++) {
          const i = products.length,
            sku = ["FST", "ELC", "CON", "SPR", "TLS"][group] + "-" + (1001 + i);
          const p = await run("products", {
            categoryId: cats[group].id,
            name: names[group][k],
            sku,
            minimum: k === 5 ? 100 : 25,
            unit: "pcs",
          });
          products.push(p);
          const target = bins[(i % 3) * 10 + (i % 9)];
          const b = await bucket(c, target.id, p.id, "Available", {});
          const initial =
            i === 0 ? 20 : k === 5 ? 18 + group * 9 : volumes[group] + k * 24;
          await postStock(c, b.id, {
            action: "Opening",
            delta: initial,
            reason: "Opening count",
            createdAt: new Date(Date.now() - 86400000 * 45),
          });
        }
      const drill = await run("products", {
        name: "Cordless Drill 18V",
        kind: "Reusable",
        tracking: "SERIAL",
        categoryId: cats[4].id,
        unit: "pcs",
        sku: "TLS-1031",
      });
      await run("opening", {
        binId: bins[4].id,
        productId: drill.id,
        quantity: 1,
        serial: "DR-0001",
      });
      // Historical training entries are posted with the same balance and journal invariants.
      const inbound = [280, 460, 330, 590, 430, 680, 515],
        outbound = [155, 238, 170, 320, 224, 435, 305];
      const sources = await t.balance.findMany({
        where: { tenantId, physical: { gt: 350 } },
        orderBy: { createdAt: "asc" },
      });
      for (let days = 29; days >= 0; days--) {
        const i = 6 - (days % 7);
        const date = new Date(Date.now() - days * 86400000);
        const b = sources[days % sources.length];
        const out = sources[(days + 4) % sources.length];
        for (const [index, ratio] of [0.65, 0.35].entries()) {
          const createdAt = new Date(
            date.getTime() - (3 - 2 * index) * 3600000,
          );
          const variation = days < 7 ? 0 : (days % 5) * 19;
          await postStock(c, b.id, {
            action: "Receipt",
            delta: Math.round((inbound[i] - variation) * ratio),
            reason: "Historical receipt register",
            createdAt,
          });
          await postStock(c, out.id, {
            action: "Stock issue",
            delta: -Math.round((outbound[i] - variation) * ratio),
            reason: "Historical issue register",
            createdAt: new Date(createdAt.getTime() + 1200000),
          });
        }
      }
      for (const [i, note] of [
        "Assembly line replenishment",
        "Routine machine service",
        "Production shift B",
        "Panel assembly",
      ].entries()) {
        const p = products[i * 3];
        const d = await run("requests", {
          employeeId: users[i].id,
          warehouseId: sites[0].id,
          note,
          priority: i === 0 ? "High" : "Normal",
          lines: [{ productId: p.id, quantity: i === 0 ? 5 : 12 + i }],
        });
        if (i > 1) {
          await run("approve", {
            id: d.id,
            lines: [{ lineId: d.line_document[0].id, quantity: 12 + i }],
          });
          if (i === 3) {
            const a = await t.allocation.findFirstOrThrow({
              where: { tenantId, lineId: d.line_document[0].id },
            });
            await run("issue", {
              id: d.id,
              allocationId: a.id,
              quantity: 15,
              method: "Manual",
            });
          }
        }
      }
      for (const i of [0, 1, 2]) {
        const warehouseId = sites[i].id;
        await run("purchases", {
          warehouseId,
          partyId: supplier.id,
          reference: "PO-24" + i,
          lines: [{ productId: products[3 + i].id, quantity: 120 + i * 20 }],
        });
        await run("sales", {
          warehouseId,
          partyId: customer.id,
          reference: "SO-81" + i,
          lines: [{ productId: products[6 + i].id, quantity: 35 + i * 10 }],
        });
      }
    },
    { timeout: 120000 },
  );
  if (process.env.SWOS_TEST_URL) {
    console.log("Scratch training site seeded");
    return;
  }
  mkdirSync(".local", { recursive: true });
  writeFileSync(
    ".local/access.txt",
    "Local training workspace only\nWorkspace ATLAS\nAdministrator login admin\nEmployee login priya\nStorekeeper login nisha\nTraining password " +
      password +
      "\n",
  );
  console.log("ATLAS ready. Local sign-in details in .local/access.txt");
}
seed()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
