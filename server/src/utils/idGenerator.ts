import type { Db } from "../lib/prisma";
import { DOC_TYPES, isDocKind, nextDocNumber } from "../lib/docNumber";

/**
 * Kept for existing callers; new code uses nextDocNumber() from lib/docNumber.
 * The prefix argument must match the document type's prefix (spec §4.2).
 */
export async function generateId(entityType: string, prefix: string, db?: Db): Promise<string> {
  if (!isDocKind(entityType)) {
    throw new Error(`Unknown document type: ${entityType}`);
  }
  if (DOC_TYPES[entityType].prefix !== prefix) {
    throw new Error(`Prefix ${prefix} does not match document type ${entityType}`);
  }
  return nextDocNumber(entityType, db);
}
