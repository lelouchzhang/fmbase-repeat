import apiClient from "@/libs/axios";
import { handleApiFailure } from "@/libs/api-failure.server";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { COOKIE_KEYS } from "@fmbase/constants";
import { Project } from "@fmbase/types";
import { connection } from "next/server";

export async function retrieveTablesFromApi(
  orgSlug: string,
  projectSlug: string,
): Promise<string[]> {
  await connection();
  const token = await retrieveTokenFromCookie();
  try {
    const { data } = await apiClient.get<string[]>(
      `/organizations/${orgSlug}/projects/${projectSlug}/tables`,
      {
        headers: {
          Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
        },
      },
    );
    return data;
  } catch (error) {
    return await handleApiFailure(error);
  }
}

export async function retrieveProjectDatabaseSchema(
  orgSlug: string,
  projectSlug: string,
) {
  await connection();
  const token = await retrieveTokenFromCookie();
  try {
    const {
      data: { databaseSchema },
    } = await apiClient.get<Project>(
      `/organizations/${orgSlug}/projects/${projectSlug}`,
      {
        headers: {
          Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
        },
      },
    );
    return databaseSchema;
  } catch (error) {
    return await handleApiFailure(error);
  }
}
