-- AlterTable
ALTER TABLE "Expenses" ADD COLUMN     "category_id" INTEGER;
-- CreateTable
CREATE TABLE "ExpenseCategories" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExpenseCategories_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategories_name_key" ON "ExpenseCategories"("name");
-- AddForeignKey
ALTER TABLE "Expenses" ADD CONSTRAINT "Expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "ExpenseCategories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Seed with the categories the app used to hardcode (same ids, so existing
-- clients sending category_id keep working).
INSERT INTO "ExpenseCategories" ("id", "name") VALUES
  (1, 'Rent'), (2, 'Utilities'), (3, 'Electricity'), (4, 'Internet'),
  (5, 'Salaries'), (6, 'Supplies'), (7, 'Stationary'), (8, 'Food'),
  (9, 'Donation'), (10, 'Marketing'), (11, 'Courier'), (12, 'Other')
ON CONFLICT DO NOTHING;
SELECT setval(pg_get_serial_sequence('"ExpenseCategories"', 'id'), (SELECT MAX("id") FROM "ExpenseCategories"));

-- Link existing expenses whose title is a category name.
UPDATE "Expenses" e SET "category_id" = c."id"
  FROM "ExpenseCategories" c
 WHERE e."category_id" IS NULL AND lower(e."title") = lower(c."name");
