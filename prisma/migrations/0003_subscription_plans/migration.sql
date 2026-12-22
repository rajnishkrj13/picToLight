CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL PRIMARY KEY,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "code" TEXT NOT NULL UNIQUE,
    "name" TEXT NOT NULL,
    "durationDays" INTEGER NOT NULL CHECK ("durationDays" BETWEEN 1 AND 3650),
    "trialDays" INTEGER NOT NULL CHECK ("trialDays" BETWEEN 0 AND 365),
    "available" BOOLEAN NOT NULL DEFAULT true,
    "entitlements" JSONB NOT NULL,
    "price" JSONB
);
ALTER TABLE "Tenant" ADD COLUMN "subscriptionPlanId" UUID;
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_subscriptionPlanId_fkey"
    FOREIGN KEY ("subscriptionPlanId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Tenant_subscriptionPlanId_idx" ON "Tenant"("subscriptionPlanId");

INSERT INTO "SubscriptionPlan" ("id", "updatedAt", "code", "name", "durationDays", "trialDays", "entitlements") VALUES
    (gen_random_uuid(), CURRENT_TIMESTAMP, 'STARTER', 'Starter', 30, 14,
     '{"users":5,"branches":1,"warehouses":1,"modules":["catalog","inventory","reports"]}'),
    (gen_random_uuid(), CURRENT_TIMESTAMP, 'PROFESSIONAL', 'Professional', 30, 14,
     '{"users":25,"branches":5,"warehouses":10,"modules":["catalog","inventory","inbound","outbound","staff","hardware","erp","reports"]}'),
    (gen_random_uuid(), CURRENT_TIMESTAMP, 'ENTERPRISE', 'Enterprise', 365, 30,
     '{"modules":["catalog","inventory","inbound","outbound","staff","hardware","erp","reports"]}');
