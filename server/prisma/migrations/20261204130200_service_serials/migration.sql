-- CreateTable
CREATE TABLE "ServiceSerials" (
    "id" SERIAL NOT NULL,
    "service_id" INTEGER NOT NULL,
    "serial_id" INTEGER NOT NULL,
    "previousStatus" "SerialStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ServiceSerials_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "ServiceSerials_service_id_serial_id_key" ON "ServiceSerials"("service_id", "serial_id");
-- AddForeignKey
ALTER TABLE "ServiceSerials" ADD CONSTRAINT "ServiceSerials_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "Services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ServiceSerials" ADD CONSTRAINT "ServiceSerials_serial_id_fkey" FOREIGN KEY ("serial_id") REFERENCES "ProductSerials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
