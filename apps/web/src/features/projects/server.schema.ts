import { PROJECTS_INTENT } from "@fmbase/constants";
import { z } from "zod";
import { createProjectSchema } from "./client.schema";

export const projectsServerSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal(PROJECTS_INTENT.CREATE),
    ...createProjectSchema.shape,
  }),
]);
