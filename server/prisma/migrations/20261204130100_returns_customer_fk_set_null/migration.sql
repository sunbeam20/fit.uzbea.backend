-- customer_id is optional now; match Prisma's optional-relation foreign keys.
ALTER TABLE "Exchanges" DROP CONSTRAINT "Exchanges_customer_id_fkey";
ALTER TABLE "SalesReturn" DROP CONSTRAINT "SalesReturn_customer_id_fkey";
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Exchanges" ADD CONSTRAINT "Exchanges_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
