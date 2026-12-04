-- Walk-in sales (no customer) can now have returns and exchanges.
ALTER TABLE "SalesReturn" ALTER COLUMN "customer_id" DROP NOT NULL;
ALTER TABLE "Exchanges" ALTER COLUMN "customer_id" DROP NOT NULL;

-- Record how much each return / exchange changed its sale, so delete can undo exactly that.
ALTER TABLE "SalesReturn" ADD COLUMN "saleAmountAdjustment" INTEGER, ADD COLUMN "salePaidAdjustment" INTEGER;
ALTER TABLE "Exchanges" ADD COLUMN "saleAmountAdjustment" INTEGER, ADD COLUMN "salePaidAdjustment" INTEGER;
