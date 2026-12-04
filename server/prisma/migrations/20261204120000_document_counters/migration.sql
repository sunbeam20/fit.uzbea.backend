-- CreateTable
CREATE TABLE "DocumentCounters" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentCounters_pkey" PRIMARY KEY ("key")
);
