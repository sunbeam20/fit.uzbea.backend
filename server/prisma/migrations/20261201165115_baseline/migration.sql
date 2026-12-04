-- CreateEnum
CREATE TYPE "Status" AS ENUM ('Active', 'Inactive');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('Active', 'Unavailable', 'Discontinued');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('New', 'PreOwned');

-- CreateEnum
CREATE TYPE "SerialStatus" AS ENUM ('Available', 'Sold', 'Returned', 'Unavailable', 'InService', 'Exchanged');

-- CreateEnum
CREATE TYPE "Warranty" AS ENUM ('Yes', 'No');

-- CreateTable
CREATE TABLE "Permissions" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "Permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermissions" (
    "id" SERIAL NOT NULL,
    "role_id" INTEGER NOT NULL,
    "permission_id" INTEGER NOT NULL,
    "can_view" BOOLEAN NOT NULL DEFAULT false,
    "can_create" BOOLEAN NOT NULL DEFAULT false,
    "can_edit" BOOLEAN NOT NULL DEFAULT false,
    "can_delete" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RolePermissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Roles" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Users" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "status" "Status" NOT NULL DEFAULT 'Active',
    "role_id" INTEGER NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "permissionOverrides" JSONB,

    CONSTRAINT "Users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customers" (
    "id" SERIAL NOT NULL,
    "custId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT NOT NULL,
    "address" TEXT,

    CONSTRAINT "Customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Suppliers" (
    "id" SERIAL NOT NULL,
    "suppId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT NOT NULL,
    "address" TEXT,

    CONSTRAINT "Suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Categories" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Products" (
    "id" SERIAL NOT NULL,
    "productCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "specification" TEXT,
    "description" TEXT,
    "quantity" INTEGER NOT NULL,
    "retailPrice" INTEGER,
    "useIndividualSerials" BOOLEAN NOT NULL DEFAULT false,
    "status" "ProductStatus" NOT NULL DEFAULT 'Active',
    "category_id" INTEGER NOT NULL,
    "created_by" INTEGER,
    "updated_by" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductSerials" (
    "id" SERIAL NOT NULL,
    "serial" TEXT NOT NULL,
    "product_id" INTEGER NOT NULL,
    "status" "SerialStatus" NOT NULL DEFAULT 'Available',
    "warranty" "Warranty" NOT NULL DEFAULT 'No',
    "purchasePrice" INTEGER NOT NULL,
    "wholesalePrice" INTEGER NOT NULL,
    "retailPrice" INTEGER NOT NULL,
    "productType" "ProductType" NOT NULL DEFAULT 'New',
    "supplier_id" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductSerials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expenses" (
    "id" SERIAL NOT NULL,
    "expenseNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT,
    "user_id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sales" (
    "id" SERIAL NOT NULL,
    "saleNo" TEXT NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "totalPaid" INTEGER NOT NULL,
    "totaldiscount" INTEGER,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "paymentMethod" TEXT,
    "note" TEXT,
    "customer_id" INTEGER,
    "user_id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesItems" (
    "id" SERIAL NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "discount" INTEGER,
    "sales_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,

    CONSTRAINT "SalesItems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesItemSerials" (
    "id" SERIAL NOT NULL,
    "salesItem_id" INTEGER NOT NULL,
    "serial_id" INTEGER NOT NULL,
    "soldPrice" INTEGER NOT NULL,
    "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesItemSerials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesReturn" (
    "id" SERIAL NOT NULL,
    "returnNo" TEXT NOT NULL,
    "total_payback" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "sales_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesReturnItems" (
    "id" SERIAL NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,
    "salesReturn_id" INTEGER NOT NULL,
    "productSerialsId" INTEGER,

    CONSTRAINT "SalesReturnItems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesReturnItemSerials" (
    "id" SERIAL NOT NULL,
    "salesReturnItem_id" INTEGER NOT NULL,
    "serial_id" INTEGER NOT NULL,
    "returnedPrice" INTEGER NOT NULL,
    "returnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesReturnItemSerials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exchanges" (
    "id" SERIAL NOT NULL,
    "exchangeNo" TEXT NOT NULL,
    "totalPaid" INTEGER NOT NULL,
    "totalPayback" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "sales_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Exchanges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangesItems" (
    "id" SERIAL NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "oldProduct_id" INTEGER NOT NULL,
    "newProduct_id" INTEGER NOT NULL,
    "exchangeId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExchangesItems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeItemSerials" (
    "id" SERIAL NOT NULL,
    "exchangeItem_id" INTEGER NOT NULL,
    "serial_id_old" INTEGER NOT NULL,
    "serial_id_new" INTEGER NOT NULL,
    "exchangePrice" INTEGER NOT NULL,
    "exchangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeItemSerials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchases" (
    "id" SERIAL NOT NULL,
    "purchaseNo" TEXT NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "totalPaid" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "supplier_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchasesItems" (
    "id" SERIAL NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "purchase_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,

    CONSTRAINT "PurchasesItems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseItemSerials" (
    "id" SERIAL NOT NULL,
    "purchaseItem_id" INTEGER NOT NULL,
    "serial_id" INTEGER NOT NULL,
    "purchasedPrice" INTEGER NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseItemSerials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchasesReturn" (
    "id" SERIAL NOT NULL,
    "returnNo" TEXT NOT NULL,
    "totalPaid" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "purchase_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchasesReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchasesReturnItems" (
    "id" SERIAL NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "products_id" INTEGER NOT NULL,
    "purchaseReturn_id" INTEGER NOT NULL,

    CONSTRAINT "PurchasesReturnItems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturnItemSerials" (
    "id" SERIAL NOT NULL,
    "purchaseReturnItem_id" INTEGER NOT NULL,
    "serial_id" INTEGER NOT NULL,
    "returnedPrice" INTEGER NOT NULL,
    "returnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReturnItemSerials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Services" (
    "id" SERIAL NOT NULL,
    "serviceNo" TEXT NOT NULL,
    "serviceProductName" TEXT NOT NULL,
    "serviceDescription" TEXT NOT NULL,
    "serviceCost" INTEGER NOT NULL,
    "serviceStatus" TEXT NOT NULL,
    "customer_id" INTEGER,
    "user_id" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Services_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Permissions_name_key" ON "Permissions"("name");

-- CreateIndex
CREATE UNIQUE INDEX "RolePermissions_role_id_permission_id_key" ON "RolePermissions"("role_id", "permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "Roles_name_key" ON "Roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE UNIQUE INDEX "Users_userId_key" ON "Users"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Users_email_key" ON "Users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Customers_custId_key" ON "Customers"("custId");

-- CreateIndex
CREATE UNIQUE INDEX "Customers_email_key" ON "Customers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Suppliers_suppId_key" ON "Suppliers"("suppId");

-- CreateIndex
CREATE UNIQUE INDEX "Suppliers_email_key" ON "Suppliers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Categories_name_key" ON "Categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Products_productCode_key" ON "Products"("productCode");

-- CreateIndex
CREATE UNIQUE INDEX "ProductSerials_serial_key" ON "ProductSerials"("serial");

-- CreateIndex
CREATE UNIQUE INDEX "Expenses_expenseNo_key" ON "Expenses"("expenseNo");

-- CreateIndex
CREATE UNIQUE INDEX "Sales_saleNo_key" ON "Sales"("saleNo");

-- CreateIndex
CREATE UNIQUE INDEX "SalesItemSerials_salesItem_id_serial_id_key" ON "SalesItemSerials"("salesItem_id", "serial_id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesReturn_returnNo_key" ON "SalesReturn"("returnNo");

-- CreateIndex
CREATE UNIQUE INDEX "SalesReturnItemSerials_salesReturnItem_id_serial_id_key" ON "SalesReturnItemSerials"("salesReturnItem_id", "serial_id");

-- CreateIndex
CREATE UNIQUE INDEX "Exchanges_exchangeNo_key" ON "Exchanges"("exchangeNo");

-- CreateIndex
CREATE UNIQUE INDEX "ExchangeItemSerials_exchangeItem_id_serial_id_old_serial_id_key" ON "ExchangeItemSerials"("exchangeItem_id", "serial_id_old", "serial_id_new");

-- CreateIndex
CREATE UNIQUE INDEX "Purchases_purchaseNo_key" ON "Purchases"("purchaseNo");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseItemSerials_purchaseItem_id_serial_id_key" ON "PurchaseItemSerials"("purchaseItem_id", "serial_id");

-- CreateIndex
CREATE UNIQUE INDEX "PurchasesReturn_returnNo_key" ON "PurchasesReturn"("returnNo");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturnItemSerials_purchaseReturnItem_id_serial_id_key" ON "PurchaseReturnItemSerials"("purchaseReturnItem_id", "serial_id");

-- CreateIndex
CREATE UNIQUE INDEX "Services_serviceNo_key" ON "Services"("serviceNo");

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "Permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Users" ADD CONSTRAINT "Users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Products" ADD CONSTRAINT "Products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Products" ADD CONSTRAINT "Products_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Products" ADD CONSTRAINT "Products_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductSerials" ADD CONSTRAINT "ProductSerials_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductSerials" ADD CONSTRAINT "ProductSerials_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expenses" ADD CONSTRAINT "Expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sales" ADD CONSTRAINT "Sales_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sales" ADD CONSTRAINT "Sales_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesItems" ADD CONSTRAINT "SalesItems_sales_id_fkey" FOREIGN KEY ("sales_id") REFERENCES "Sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesItems" ADD CONSTRAINT "SalesItems_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesItemSerials" ADD CONSTRAINT "SalesItemSerials_salesItem_id_fkey" FOREIGN KEY ("salesItem_id") REFERENCES "SalesItems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesItemSerials" ADD CONSTRAINT "SalesItemSerials_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_sales_id_fkey" FOREIGN KEY ("sales_id") REFERENCES "Sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturnItems" ADD CONSTRAINT "SalesReturnItems_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturnItems" ADD CONSTRAINT "SalesReturnItems_salesReturn_id_fkey" FOREIGN KEY ("salesReturn_id") REFERENCES "SalesReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturnItems" ADD CONSTRAINT "SalesReturnItems_productSerialsId_fkey" FOREIGN KEY ("productSerialsId") REFERENCES "ProductSerials"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturnItemSerials" ADD CONSTRAINT "SalesReturnItemSerials_salesReturnItem_id_fkey" FOREIGN KEY ("salesReturnItem_id") REFERENCES "SalesReturnItems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturnItemSerials" ADD CONSTRAINT "SalesReturnItemSerials_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exchanges" ADD CONSTRAINT "Exchanges_sales_id_fkey" FOREIGN KEY ("sales_id") REFERENCES "Sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exchanges" ADD CONSTRAINT "Exchanges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exchanges" ADD CONSTRAINT "Exchanges_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangesItems" ADD CONSTRAINT "ExchangesItems_oldProduct_id_fkey" FOREIGN KEY ("oldProduct_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangesItems" ADD CONSTRAINT "ExchangesItems_newProduct_id_fkey" FOREIGN KEY ("newProduct_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangesItems" ADD CONSTRAINT "ExchangesItems_exchangeId_fkey" FOREIGN KEY ("exchangeId") REFERENCES "Exchanges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangeItemSerials" ADD CONSTRAINT "ExchangeItemSerials_exchangeItem_id_fkey" FOREIGN KEY ("exchangeItem_id") REFERENCES "ExchangesItems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangeItemSerials" ADD CONSTRAINT "ExchangeItemSerials_serial_id_old_fkey" FOREIGN KEY ("serial_id_old") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangeItemSerials" ADD CONSTRAINT "ExchangeItemSerials_serial_id_new_fkey" FOREIGN KEY ("serial_id_new") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchases" ADD CONSTRAINT "Purchases_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchases" ADD CONSTRAINT "Purchases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesItems" ADD CONSTRAINT "PurchasesItems_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "Purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesItems" ADD CONSTRAINT "PurchasesItems_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItemSerials" ADD CONSTRAINT "PurchaseItemSerials_purchaseItem_id_fkey" FOREIGN KEY ("purchaseItem_id") REFERENCES "PurchasesItems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItemSerials" ADD CONSTRAINT "PurchaseItemSerials_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesReturn" ADD CONSTRAINT "PurchasesReturn_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "Purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesReturn" ADD CONSTRAINT "PurchasesReturn_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesReturn" ADD CONSTRAINT "PurchasesReturn_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesReturnItems" ADD CONSTRAINT "PurchasesReturnItems_products_id_fkey" FOREIGN KEY ("products_id") REFERENCES "Products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchasesReturnItems" ADD CONSTRAINT "PurchasesReturnItems_purchaseReturn_id_fkey" FOREIGN KEY ("purchaseReturn_id") REFERENCES "PurchasesReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItemSerials" ADD CONSTRAINT "PurchaseReturnItemSerials_purchaseReturnItem_id_fkey" FOREIGN KEY ("purchaseReturnItem_id") REFERENCES "PurchasesReturnItems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItemSerials" ADD CONSTRAINT "PurchaseReturnItemSerials_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Services" ADD CONSTRAINT "Services_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Services" ADD CONSTRAINT "Services_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

