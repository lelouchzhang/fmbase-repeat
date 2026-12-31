import { resolveApiFailure } from "@/libs/api-failure";
import { handleApiFailure } from "@/libs/api-failure.server";
import apiClient from "@/libs/axios";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { COOKIE_KEYS } from "@fmbase/constants";
import { Project, ProjectApiDocs, ProjectServiceKey } from "@fmbase/types";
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
    const [projectRes, tableRes, serviceRoleApiKey] = await Promise.all([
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
      // 非管理员读取 service role key 会收到 403，只隐藏该密钥而不阻断文档页。
      apiClient
        .get<ProjectServiceKey>(
          `/organizations/${orgSlug}/projects/${projectSlug}/service-role-key`,
          { headers },
        )
        .then((res) => res.data.serviceRoleApiKey)
        .catch((error: unknown) => {
          if (resolveApiFailure(error).kind === "forbidden") return null;
          throw error;
        }),
    ]);

    const { projectUrl, anonymousApiKey } = projectRes.data;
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
