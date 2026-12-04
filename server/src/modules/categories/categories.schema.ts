import { z } from "zod";
import { requiredText } from "../../lib/http";

export const categoryBody = z.object({
  name: requiredText("Category name"),
});
export type CategoryInput = z.infer<typeof categoryBody>;
