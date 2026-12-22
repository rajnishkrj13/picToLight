import { Context, authorized, visibleUser } from "./core";
import { plan } from "./access";
export async function snapshot(c: Context) {
  const { t, tenantId, sites, user } = c;
  const where = { tenantId };
  const admin = authorized(c);
  const staff = user.role !== "Employee";
  const warehouses = await t.warehouse.findMany({
    where: { tenantId, id: { in: sites } },
  });
  const branches = await t.branch.findMany({
    where: {
      tenantId,
      ...(!admin && { id: { in: warehouses.map((w) => w.branchId) } }),
    },
  });
  const companies = await t.company.findMany({
    where: {
      tenantId,
      ...(!admin && { id: { in: branches.map((w) => w.companyId) } }),
    },
  });
  const users = await t.user.findMany({
    where: {
      tenantId,
      ...(!admin && {
        OR: [
          { id: user.id },
          ...(staff
            ? [{ grant_user: { some: { warehouseId: { in: sites } } } }]
            : []),
        ],
      }),
    },
    select: {
      ...visibleUser,
      grant_user: {
        where: { warehouseId: { in: sites } },
        select: { warehouseId: true },
      },
    },
  });
  const audit = authorized(c, "Auditor")
    ? await t.audit.findMany({
        where: { tenantId, ...(!admin && { warehouseId: { in: sites } }) },
        select: {
          id: true,
          actorId: true,
          action: true,
          createdAt: true,
          details: true,
          documentId: true,
          warehouseId: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      })
    : [];
  const categories = await t.category.findMany({ where });
  const products = await t.product.findMany({
    where,
    orderBy: { name: "asc" },
  });
  const bins = await t.bin.findMany({
    where: { tenantId, warehouseId: { in: sites } },
    orderBy: { priority: "asc" },
  });
  const parties = staff ? await t.party.findMany({ where }) : [];
  const balances = await t.balance.findMany({
    where: { tenantId, bin: { warehouseId: { in: sites } } },
  });
  const movements = staff
    ? await t.movement.findMany({
        where: { tenantId, balance: { bin: { warehouseId: { in: sites } } } },
        orderBy: { createdAt: "desc" },
        take: 5000,
      })
    : [];
  const documents = await t.document.findMany({
    where: {
      tenantId,
      warehouseId: { in: sites },
      AND: [
        { OR: [{ destinationId: null }, { destinationId: { in: sites } }] },
      ],
      ...(!staff && { employeeId: user.id }),
    },
    include: {
      line_document: {
        include: { allocation_line: { include: { custody_allocation: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  const devices = await t.device.findMany({
    where: { tenantId, bin: { warehouseId: { in: sites } } },
    select: {
      id: true,
      binId: true,
      name: true,
      lastSeen: true,
      firmware: true,
    },
  });
  const lightQuery = {
    where: {
      tenantId,
      deviceId: { in: devices.map((d) => d.id) },
      ...(!staff && { session: { userId: user.id } }),
    },
    select: {
      id: true,
      state: true,
      error: true,
      litAt: true,
      createdAt: true,
      allocationId: true,
      deviceId: true,
      expires: true,
      quantity: true,
    },
    orderBy: { createdAt: "desc" as const },
  };
  const activeLights = await t.command.findMany({
    ...lightQuery,
    where: { ...lightQuery.where, state: "Pending" },
  });
  const recentLights = await t.command.findMany({
    ...lightQuery,
    where: { ...lightQuery.where, state: { not: "Pending" } },
    take: 100,
  });
  const connections = admin ? await t.connection.findMany({ where }) : [];
  const deliveries = admin
    ? await t.delivery.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 300,
      })
    : [];
  const inspected = staff
    ? (
        await t.audit.findMany({
          where: {
            tenantId,
            action: "inspect-return",
            warehouseId: { in: sites },
          },
          select: { details: true },
        })
      ).map((a) => (a.details as any).movementId)
    : [];
  const tenant = await t.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  return {
    inspected,
    connections,
    deliveries,
    devices,
    lights: [...activeLights, ...recentLights],
    balances,
    movements,
    documents,
    categories,
    products,
    bins,
    parties,
    tenant: { ...tenant, plan: plan(tenant.code, tenant.plan) },
    user: users.find((u) => u.id === user.id),
    companies,
    branches,
    warehouses,
    users,
    audit,
    simulatorUrl:
      process.env.SWOS_PICKLAB === "1" ? "http://127.0.0.1:4181/" : null,
  };
}
