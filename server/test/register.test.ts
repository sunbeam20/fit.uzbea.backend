import { afterEach, describe, expect, it } from "vitest";
import { VIEW_ONLY } from "../src/auth/roles";
import { prisma } from "../src/lib/prisma";
import { register } from "../src/modules/users/users.service";

describe("public sign-up", () => {
  const email = `signup-${Date.now()}@example.test`;

  afterEach(async () => {
    await prisma.users.deleteMany({ where: { email } });
  });

  it("creates a view-only account, even though sales and admin roles exist", async () => {
    const { user } = await register({ name: "Visitor", email, password: "visitor-pass-1" });
    expect(user.role).toBe(VIEW_ONLY);

    const saved = await prisma.users.findFirst({ where: { email }, include: { Roles: true } });
    expect(saved?.Roles?.name).toBe(VIEW_ONLY);
  });
});
