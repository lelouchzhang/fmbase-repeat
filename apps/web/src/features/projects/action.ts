"use server";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { projectsServerSchema } from "./server.schema";
import { z } from "zod";
import { COOKIE_KEYS, PROJECTS_INTENT } from "@fmbase/constants";
import apiClient from "@/libs/axios";
import { isAxiosError } from "axios";
import { revalidatePath } from "next/cache";

export type ProjectsActionState = {
  error?: string;
  success?: string;
};
export async function projectsAction(
  { slug }: { slug: string },
  _prev: ProjectsActionState,
  formData: FormData,
): Promise<ProjectsActionState> {
  const raw = Object.fromEntries(formData);
  const parsedData = projectsServerSchema.safeParse(raw);
  if (!parsedData.success) {
    const flat = z.flattenError(parsedData.error);
    return {
      error:
        flat.formErrors[0] ??
        Object.values(flat.fieldErrors).flat()[0] ??
        "Invalid form input",
    };
  }

  const token = await retrieveTokenFromCookie();
  const { intent, ...data } = parsedData.data;
  try {
    switch (intent) {
      case PROJECTS_INTENT.CREATE: {
        await apiClient.post(`/organizations/${slug}/projects`, data, {
          headers: { Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}` },
        });
        revalidatePath(`/organizations/${slug}/projects`);
        return { success: "Project created!" };
      }
    }

  } catch (error) {
    if (isAxiosError<{ message?: string }>(error)) {
      return { error: error.response?.data?.message ?? "Something went wrong" };
    }
    return { error: "Something went wrong" };
  }
}
