import apiClient from "@/libs/axios";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { COOKIE_KEYS } from "@fmbase/constants";
import { Project, ProjectSummary } from "@fmbase/types";
import { redirect } from "next/navigation";
import { connection } from "next/server";

export async function retrieveProjectsFromApi(
  oSlug: string,
): Promise<ProjectSummary[]> {
  await connection();
  const token = await retrieveTokenFromCookie();

  try {
    const { data } = await apiClient.get<ProjectSummary[]>(
      `/organizations/${oSlug}/projects`,
      {
        headers: {
          Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
        },
      },
    );
    return data;
  } catch {
    redirect("/organizations");
  }
}

export async function retrieveProjectBySlugFromApi(
  oSlug: string,
  pSlug: string,
): Promise<Project> {
  await connection();
  const token = await retrieveTokenFromCookie();

  try {
    const { data } = await apiClient.get<Project>(
      `/organizations/${oSlug}/projects/${pSlug}`,
      {
        headers: {
          Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
        },
      },
    );
    return data;
  } catch {
    redirect("/organizations");
  }
}
