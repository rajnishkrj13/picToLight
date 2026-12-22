-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Tenant" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Branch" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "companyId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT '',
    "costCentre" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Grant" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "token" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,
    "userId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Audit" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "actorId" UUID NOT NULL,
    "warehouseId" UUID,
    "documentId" UUID,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "parentId" UUID,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "barcode" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "minimum" INTEGER NOT NULL DEFAULT 0,
    "maximum" INTEGER NOT NULL DEFAULT 0,
    "policy" TEXT NOT NULL DEFAULT 'FIFO',
    "tracking" TEXT NOT NULL DEFAULT 'NONE',
    "kind" TEXT NOT NULL DEFAULT 'Consumable',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "categoryId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bin" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "code" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "aisle" TEXT NOT NULL DEFAULT '',
    "rack" TEXT NOT NULL DEFAULT '',
    "shelf" TEXT NOT NULL DEFAULT '',
    "position" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 1,
    "warehouseId" UUID NOT NULL,
    "categoryId" UUID,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Bin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Balance" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "batch" TEXT NOT NULL DEFAULT '',
    "serial" TEXT NOT NULL DEFAULT '',
    "expiry" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL,
    "physical" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "binId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Balance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Party" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Party_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "number" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT 'Normal',
    "due" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "expires" TIMESTAMP(3),
    "meta" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "warehouseId" UUID NOT NULL,
    "destinationId" UUID,
    "employeeId" UUID,
    "partyId" UUID,
    "creatorId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Line" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requested" INTEGER NOT NULL,
    "approved" INTEGER NOT NULL DEFAULT 0,
    "received" INTEGER NOT NULL DEFAULT 0,
    "accepted" INTEGER NOT NULL DEFAULT 0,
    "rejected" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "returned" INTEGER NOT NULL DEFAULT 0,
    "baseline" INTEGER,
    "batch" TEXT NOT NULL DEFAULT '',
    "serial" TEXT NOT NULL DEFAULT '',
    "expiry" TEXT NOT NULL DEFAULT '',
    "documentId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "sourceId" UUID,
    "targetId" UUID,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Allocation" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "allocated" INTEGER NOT NULL,
    "reserved" INTEGER NOT NULL,
    "issued" INTEGER NOT NULL DEFAULT 0,
    "returned" INTEGER NOT NULL DEFAULT 0,
    "lineId" UUID NOT NULL,
    "balanceId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Movement" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "hold" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "method" TEXT NOT NULL DEFAULT '',
    "balanceId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "lineId" UUID,
    "allocationId" UUID,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Custody" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due" TEXT NOT NULL,
    "condition" TEXT NOT NULL DEFAULT 'Issued',
    "returnedAt" TIMESTAMP(3),
    "allocationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Custody_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "firmware" TEXT NOT NULL DEFAULT '',
    "lastSeen" TIMESTAMP(3),
    "secretHash" TEXT NOT NULL,
    "binId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Command" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quantity" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT NOT NULL DEFAULT '',
    "deviceId" UUID NOT NULL,
    "allocationId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Command_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Connection" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reference" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "payload" JSONB NOT NULL,
    "connectionId" UUID NOT NULL,
    "auditId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_code_key" ON "Tenant"("code");

-- CreateIndex
CREATE INDEX "Company_tenantId_createdAt_idx" ON "Company"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Company_tenantId_id_key" ON "Company"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Company_tenantId_code_key" ON "Company"("tenantId", "code");

-- CreateIndex
CREATE INDEX "Branch_tenantId_createdAt_idx" ON "Branch"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Branch_tenantId_companyId_idx" ON "Branch"("tenantId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_tenantId_id_key" ON "Branch"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_tenantId_code_key" ON "Branch"("tenantId", "code");

-- CreateIndex
CREATE INDEX "Warehouse_tenantId_createdAt_idx" ON "Warehouse"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Warehouse_tenantId_branchId_idx" ON "Warehouse"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_tenantId_id_key" ON "Warehouse"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_tenantId_code_key" ON "Warehouse"("tenantId", "code");

-- CreateIndex
CREATE INDEX "User_tenantId_createdAt_idx" ON "User"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_id_key" ON "User"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_login_key" ON "User"("tenantId", "login");

-- CreateIndex
CREATE INDEX "Grant_tenantId_createdAt_idx" ON "Grant"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Grant_tenantId_userId_idx" ON "Grant"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "Grant_tenantId_warehouseId_idx" ON "Grant"("tenantId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "Grant_tenantId_id_key" ON "Grant"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Grant_tenantId_userId_warehouseId_key" ON "Grant"("tenantId", "userId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_tenantId_createdAt_idx" ON "Session"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Session_tenantId_userId_idx" ON "Session"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tenantId_id_key" ON "Session"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Audit_tenantId_createdAt_idx" ON "Audit"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Audit_tenantId_actorId_idx" ON "Audit"("tenantId", "actorId");

-- CreateIndex
CREATE INDEX "Audit_tenantId_warehouseId_idx" ON "Audit"("tenantId", "warehouseId");

-- CreateIndex
CREATE INDEX "Audit_tenantId_documentId_idx" ON "Audit"("tenantId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "Audit_tenantId_id_key" ON "Audit"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Audit_tenantId_actorId_key_key" ON "Audit"("tenantId", "actorId", "key");

-- CreateIndex
CREATE INDEX "Category_tenantId_createdAt_idx" ON "Category"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Category_tenantId_parentId_idx" ON "Category"("tenantId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_tenantId_id_key" ON "Category"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Category_tenantId_name_key" ON "Category"("tenantId", "name");

-- CreateIndex
CREATE INDEX "Product_tenantId_createdAt_idx" ON "Product"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Product_tenantId_categoryId_idx" ON "Product"("tenantId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_tenantId_id_key" ON "Product"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Product_tenantId_sku_key" ON "Product"("tenantId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "Product_tenantId_barcode_key" ON "Product"("tenantId", "barcode");

-- CreateIndex
CREATE INDEX "Bin_tenantId_createdAt_idx" ON "Bin"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Bin_tenantId_warehouseId_idx" ON "Bin"("tenantId", "warehouseId");

-- CreateIndex
CREATE INDEX "Bin_tenantId_categoryId_idx" ON "Bin"("tenantId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Bin_tenantId_id_key" ON "Bin"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Bin_tenantId_warehouseId_code_key" ON "Bin"("tenantId", "warehouseId", "code");

-- CreateIndex
CREATE INDEX "Balance_tenantId_createdAt_idx" ON "Balance"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Balance_tenantId_binId_idx" ON "Balance"("tenantId", "binId");

-- CreateIndex
CREATE INDEX "Balance_tenantId_productId_idx" ON "Balance"("tenantId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "Balance_tenantId_id_key" ON "Balance"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Balance_tenantId_binId_productId_batch_serial_expiry_status_key" ON "Balance"("tenantId", "binId", "productId", "batch", "serial", "expiry", "status");

-- CreateIndex
CREATE INDEX "Party_tenantId_createdAt_idx" ON "Party"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Party_tenantId_id_key" ON "Party"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Party_tenantId_name_kind_key" ON "Party"("tenantId", "name", "kind");

-- CreateIndex
CREATE INDEX "Document_tenantId_createdAt_idx" ON "Document"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Document_tenantId_warehouseId_idx" ON "Document"("tenantId", "warehouseId");

-- CreateIndex
CREATE INDEX "Document_tenantId_destinationId_idx" ON "Document"("tenantId", "destinationId");

-- CreateIndex
CREATE INDEX "Document_tenantId_employeeId_idx" ON "Document"("tenantId", "employeeId");

-- CreateIndex
CREATE INDEX "Document_tenantId_partyId_idx" ON "Document"("tenantId", "partyId");

-- CreateIndex
CREATE INDEX "Document_tenantId_creatorId_idx" ON "Document"("tenantId", "creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "Document_tenantId_id_key" ON "Document"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Document_tenantId_number_key" ON "Document"("tenantId", "number");

-- CreateIndex
CREATE INDEX "Line_tenantId_createdAt_idx" ON "Line"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Line_tenantId_documentId_idx" ON "Line"("tenantId", "documentId");

-- CreateIndex
CREATE INDEX "Line_tenantId_productId_idx" ON "Line"("tenantId", "productId");

-- CreateIndex
CREATE INDEX "Line_tenantId_sourceId_idx" ON "Line"("tenantId", "sourceId");

-- CreateIndex
CREATE INDEX "Line_tenantId_targetId_idx" ON "Line"("tenantId", "targetId");

-- CreateIndex
CREATE UNIQUE INDEX "Line_tenantId_id_key" ON "Line"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Allocation_tenantId_createdAt_idx" ON "Allocation"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Allocation_tenantId_lineId_idx" ON "Allocation"("tenantId", "lineId");

-- CreateIndex
CREATE INDEX "Allocation_tenantId_balanceId_idx" ON "Allocation"("tenantId", "balanceId");

-- CreateIndex
CREATE UNIQUE INDEX "Allocation_tenantId_id_key" ON "Allocation"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Movement_tenantId_createdAt_idx" ON "Movement"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Movement_tenantId_balanceId_idx" ON "Movement"("tenantId", "balanceId");

-- CreateIndex
CREATE INDEX "Movement_tenantId_actorId_idx" ON "Movement"("tenantId", "actorId");

-- CreateIndex
CREATE INDEX "Movement_tenantId_lineId_idx" ON "Movement"("tenantId", "lineId");

-- CreateIndex
CREATE INDEX "Movement_tenantId_allocationId_idx" ON "Movement"("tenantId", "allocationId");

-- CreateIndex
CREATE UNIQUE INDEX "Movement_tenantId_id_key" ON "Movement"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Custody_tenantId_createdAt_idx" ON "Custody"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Custody_tenantId_allocationId_idx" ON "Custody"("tenantId", "allocationId");

-- CreateIndex
CREATE INDEX "Custody_tenantId_employeeId_idx" ON "Custody"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Custody_tenantId_id_key" ON "Custody"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Custody_tenantId_allocationId_key" ON "Custody"("tenantId", "allocationId");

-- CreateIndex
CREATE INDEX "Device_tenantId_createdAt_idx" ON "Device"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Device_tenantId_binId_idx" ON "Device"("tenantId", "binId");

-- CreateIndex
CREATE UNIQUE INDEX "Device_tenantId_id_key" ON "Device"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Device_tenantId_binId_key" ON "Device"("tenantId", "binId");

-- CreateIndex
CREATE INDEX "Command_tenantId_createdAt_idx" ON "Command"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Command_tenantId_deviceId_idx" ON "Command"("tenantId", "deviceId");

-- CreateIndex
CREATE INDEX "Command_tenantId_allocationId_idx" ON "Command"("tenantId", "allocationId");

-- CreateIndex
CREATE INDEX "Command_tenantId_sessionId_idx" ON "Command"("tenantId", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Command_tenantId_id_key" ON "Command"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Connection_tenantId_createdAt_idx" ON "Connection"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Connection_tenantId_id_key" ON "Connection"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Connection_tenantId_profile_key" ON "Connection"("tenantId", "profile");

-- CreateIndex
CREATE INDEX "Delivery_tenantId_createdAt_idx" ON "Delivery"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Delivery_tenantId_connectionId_idx" ON "Delivery"("tenantId", "connectionId");

-- CreateIndex
CREATE INDEX "Delivery_tenantId_auditId_idx" ON "Delivery"("tenantId", "auditId");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_tenantId_id_key" ON "Delivery"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_tenantId_connectionId_auditId_key" ON "Delivery"("tenantId", "connectionId", "auditId");

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "Company"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_tenantId_branchId_fkey" FOREIGN KEY ("tenantId", "branchId") REFERENCES "Branch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_tenantId_warehouseId_fkey" FOREIGN KEY ("tenantId", "warehouseId") REFERENCES "Warehouse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_tenantId_actorId_fkey" FOREIGN KEY ("tenantId", "actorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_tenantId_warehouseId_fkey" FOREIGN KEY ("tenantId", "warehouseId") REFERENCES "Warehouse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_tenantId_documentId_fkey" FOREIGN KEY ("tenantId", "documentId") REFERENCES "Document"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_tenantId_parentId_fkey" FOREIGN KEY ("tenantId", "parentId") REFERENCES "Category"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_tenantId_categoryId_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "Category"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Bin" ADD CONSTRAINT "Bin_tenantId_warehouseId_fkey" FOREIGN KEY ("tenantId", "warehouseId") REFERENCES "Warehouse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Bin" ADD CONSTRAINT "Bin_tenantId_categoryId_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "Category"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Bin" ADD CONSTRAINT "Bin_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Balance" ADD CONSTRAINT "Balance_tenantId_binId_fkey" FOREIGN KEY ("tenantId", "binId") REFERENCES "Bin"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Balance" ADD CONSTRAINT "Balance_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Balance" ADD CONSTRAINT "Balance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Party" ADD CONSTRAINT "Party_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_warehouseId_fkey" FOREIGN KEY ("tenantId", "warehouseId") REFERENCES "Warehouse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_destinationId_fkey" FOREIGN KEY ("tenantId", "destinationId") REFERENCES "Warehouse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_partyId_fkey" FOREIGN KEY ("tenantId", "partyId") REFERENCES "Party"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_creatorId_fkey" FOREIGN KEY ("tenantId", "creatorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Line" ADD CONSTRAINT "Line_tenantId_documentId_fkey" FOREIGN KEY ("tenantId", "documentId") REFERENCES "Document"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Line" ADD CONSTRAINT "Line_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Line" ADD CONSTRAINT "Line_tenantId_sourceId_fkey" FOREIGN KEY ("tenantId", "sourceId") REFERENCES "Balance"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Line" ADD CONSTRAINT "Line_tenantId_targetId_fkey" FOREIGN KEY ("tenantId", "targetId") REFERENCES "Bin"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Line" ADD CONSTRAINT "Line_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_tenantId_lineId_fkey" FOREIGN KEY ("tenantId", "lineId") REFERENCES "Line"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_tenantId_balanceId_fkey" FOREIGN KEY ("tenantId", "balanceId") REFERENCES "Balance"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_tenantId_balanceId_fkey" FOREIGN KEY ("tenantId", "balanceId") REFERENCES "Balance"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_tenantId_actorId_fkey" FOREIGN KEY ("tenantId", "actorId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_tenantId_lineId_fkey" FOREIGN KEY ("tenantId", "lineId") REFERENCES "Line"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_tenantId_allocationId_fkey" FOREIGN KEY ("tenantId", "allocationId") REFERENCES "Allocation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Movement" ADD CONSTRAINT "Movement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Custody" ADD CONSTRAINT "Custody_tenantId_allocationId_fkey" FOREIGN KEY ("tenantId", "allocationId") REFERENCES "Allocation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Custody" ADD CONSTRAINT "Custody_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Custody" ADD CONSTRAINT "Custody_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_tenantId_binId_fkey" FOREIGN KEY ("tenantId", "binId") REFERENCES "Bin"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Command" ADD CONSTRAINT "Command_tenantId_deviceId_fkey" FOREIGN KEY ("tenantId", "deviceId") REFERENCES "Device"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Command" ADD CONSTRAINT "Command_tenantId_allocationId_fkey" FOREIGN KEY ("tenantId", "allocationId") REFERENCES "Allocation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Command" ADD CONSTRAINT "Command_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "Session"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Command" ADD CONSTRAINT "Command_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Connection" ADD CONSTRAINT "Connection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "Connection"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_tenantId_auditId_fkey" FOREIGN KEY ("tenantId", "auditId") REFERENCES "Audit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Balance" ADD CONSTRAINT balance_bounds CHECK (physical >= reserved AND reserved >= 0 AND (serial='' OR physical <= 1));
CREATE UNIQUE INDEX live_serial ON "Balance" ("tenantId","productId",serial) WHERE serial<>'' AND physical>0;
ALTER TABLE "Allocation" ADD CONSTRAINT commitment_bounds CHECK (allocated > 0 AND reserved >= 0 AND issued >= returned AND returned >= 0 AND issued + reserved <= allocated);
ALTER TABLE "Line" ADD CONSTRAINT line_bounds CHECK (requested >= 0 AND approved BETWEEN 0 AND requested AND accepted + rejected <= received AND returned >= 0);
ALTER TABLE "Movement" ADD CONSTRAINT nonempty CHECK (delta<>0 OR hold<>0);
CREATE UNIQUE INDEX active_command ON "Command" ("tenantId","deviceId") WHERE state = 'Pending';
CREATE INDEX pending_delivery ON "Delivery" (state, "retryAt");
CREATE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Append-only history';
END;
$$;
CREATE TRIGGER immutable_journal BEFORE UPDATE OR DELETE ON "Movement" FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON "Audit" FOR EACH ROW EXECUTE FUNCTION reject_mutation();
