import { z } from "zod";
import type { CreateProjectInput } from "@fmbase/types";

export const createProjectSchema = z.object({
  name: z
    .string()
    .min(2, "Name must be at least 2 characters")
    .max(50, "Name must be at most 100 characters"),
}) satisfies z.ZodType<CreateProjectInput>;
