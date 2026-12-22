ALTER TABLE "Tenant" ADD COLUMN "plan" JSONB;

CREATE TABLE "PlatformOperator" (
    "id" UUID NOT NULL PRIMARY KEY,
    "login" TEXT NOT NULL UNIQUE,
    "hash" TEXT NOT NULL
);
CREATE TABLE "PlatformSession" (
    "id" UUID NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL UNIQUE,
    "expires" TIMESTAMP(3) NOT NULL,
    "operatorId" UUID NOT NULL REFERENCES "PlatformOperator"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "PlatformAudit" (
    "id" UUID NOT NULL PRIMARY KEY,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "operatorId" UUID NOT NULL REFERENCES "PlatformOperator"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TRIGGER immutable_platform_audit BEFORE UPDATE OR DELETE ON "PlatformAudit" FOR EACH ROW EXECUTE FUNCTION reject_mutation();
