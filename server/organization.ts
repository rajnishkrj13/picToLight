import { z } from "zod";
import {
  command,
  permit,
  code,
  title,
  uid,
  roles,
  passwordHash,
  visibleUser,
  site,
  found,
  allow,
  check,
} from "./core";
const named = z.strictObject({ name: title, code });
command("companies", named, async (c, data) => {
  permit(c);
  return c.t.company.create({ data: { ...data, tenantId: c.tenantId } });
});
command("branches", named.extend({ companyId: uid }), async (c, data) => {
  permit(c);
  const { t, tenantId } = c;
  found(await t.company.findFirst({ where: { tenantId, id: data.companyId } }));
  return t.branch.create({ data: { ...data, tenantId } });
});
command("warehouses", named.extend({ branchId: uid }), async (c, data) => {
  permit(c);
  const { t, tenantId } = c;
  found(await t.branch.findFirst({ where: { tenantId, id: data.branchId } }));
  return t.warehouse.create({ data: { ...data, tenantId } });
});
const access = { role: z.enum(roles), sites: z.array(uid).max(200) };
command(
  "users",
  z.strictObject({
    ...access,
    name: title,
    login: title.toLowerCase(),
    password: z.string().min(12).max(200),
    department: title.optional(),
    costCentre: title.optional(),
  }),
  async (c, { sites, password, ...data }) => {
    permit(c);
    const { t, tenantId } = c;
    const u = await t.user.create({
      data: { tenantId, ...data, hash: await passwordHash(password) },
      select: visibleUser,
    });
    for (const id of new Set(sites))
      await t.grant.create({
        data: { tenantId, userId: u.id, warehouseId: site(c, id) },
      });
    return u;
  },
);
command(
  "access",
  z.strictObject({ ...access, userId: uid, active: z.boolean() }),
  async (c, { userId, sites, ...data }) => {
    permit(c);
    const { t, tenantId } = c;
    allow(c.user.id !== userId);
    found(await t.user.findFirst({ where: { id: userId, tenantId } }));
    await t.grant.deleteMany({ where: { tenantId, userId } });
    for (const id of new Set(sites))
      await t.grant.create({
        data: { tenantId, userId, warehouseId: site(c, id) },
      });
    await t.session.updateMany({
      where: { tenantId, userId },
      data: { expires: new Date() },
    });
    return t.user.update({
      where: { id: userId, tenantId },
      data,
      select: visibleUser,
    });
  },
);
command(
  "settings",
  z.strictObject({
    skuPrefix: code,
    reservationHours: z.number().int().min(1).max(720),
    autoLimit: z.number().int().min(0).max(10000),
  }),
  async (c, settings) => {
    permit(c);
    return c.t.tenant.update({ where: { id: c.tenantId }, data: { settings } });
  },
);
