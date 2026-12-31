import { handleApiFailure } from "@/libs/api-failure.server";
import apiClient from "@/libs/axios";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { COOKIE_KEYS } from "@fmbase/constants";
import { Project, ProjectApiDocs } from "@fmbase/types";
import { connection } from "next/server";
import { buildEndPoints } from "./api-docs-helpers";

export async function retrieveApiDocsFromApi(
  orgSlug: string,
  projectSlug: string,
): Promise<ProjectApiDocs> {
  await connection();
  const token = await retrieveTokenFromCookie();
  const headers = {
    Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
  };

  try {
    const [projectRes, tableRes] = await Promise.all([
      apiClient.get<Project>(
        `/organizations/${orgSlug}/projects/${projectSlug}`,
        {
          headers,
        },
      ),
      apiClient.get<string[]>(
        `/organizations/${orgSlug}/projects/${projectSlug}/tables`,
        { headers },
      ),
    ]);

    const { projectUrl, anonymousApiKey, serviceRoleApiKey } = projectRes.data;
    const tableNames = tableRes.data;

    return {
      projectUrl,
      anonymousApiKey,
      serviceRoleApiKey,
      tables: tableNames.map((name) => ({
        name,
        endpoints: buildEndPoints(projectUrl, name),
      })),
    };
  } catch (error) {
    return await handleApiFailure(error);
  }
}
