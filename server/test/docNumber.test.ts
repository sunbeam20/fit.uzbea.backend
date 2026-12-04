import { afterAll, describe, expect, it } from "vitest";
import { formatDocNumber, incrementCounter, nextDocNumber } from "../src/lib/docNumber";
import { prisma } from "../src/lib/prisma";
import { withRollback } from "./helpers";

const TEST_KEY = `TEST-COUNTER-${Date.now()}`;

afterAll(async () => {
  await prisma.documentCounters.deleteMany({ where: { key: TEST_KEY } });
  await prisma.$disconnect();
});

describe("document numbers", () => {
  it("formats with five-digit padding", () => {
    expect(formatDocNumber("SALE", 1)).toBe("SALE-00001");
    expect(formatDocNumber("SALE", 123456)).toBe("SALE-123456");
  });

  it("concurrent increments never repeat a value", async () => {
    const values = await Promise.all(
      Array.from({ length: 20 }, () => incrementCounter(prisma, TEST_KEY)),
    );
    expect(new Set(values).size).toBe(20);
    expect(Math.max(...values)).toBe(20);
  });

  it("first use starts after the highest existing number", () =>
    withRollback(async (tx) => {
      await tx.documentCounters.deleteMany({ where: { key: "SALE" } });
      const rows = await tx.$queryRawUnsafe<{ max: number }[]>(
        `SELECT COALESCE(MAX(CAST(substring("saleNo" FROM '([0-9]+)$') AS INTEGER)), 0) AS max FROM "Sales"`,
      );
      const next = await nextDocNumber("sales", tx);
      expect(next).toBe(formatDocNumber("SALE", Number(rows[0].max) + 1));
      expect(await nextDocNumber("sales", tx)).toBe(formatDocNumber("SALE", Number(rows[0].max) + 2));
    }));
});
