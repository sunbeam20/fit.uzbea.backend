/** Shared Prisma selects. Use these instead of `Users: true` so password hashes never load. */
export const userPublic = { select: { id: true, name: true, email: true } } as const;
export const userWithCode = { select: { id: true, name: true, email: true, userId: true } } as const;
export const userName = { select: { name: true } } as const;
