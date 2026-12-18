import apiClient from "@/libs/axios";
import { handleApiFailure } from "@/libs/api-failure.server";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { COOKIE_KEYS } from "@fmbase/constants";
import {
  OrganizationWithMeta,
  OrganizationWithRole,
} from "@fmbase/types";
import { connection } from "next/server";

export async function retrieveMyOrganizationsFromApi(): Promise<
  OrganizationWithMeta[]
> {
  await connection();
  const token = await retrieveTokenFromCookie();
  try {
    const { data } = await apiClient.get<OrganizationWithMeta[]>(
      `/organizations`,
      {
        headers: {
          Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
        },
        withCredentials: true,
      },
    );
    return data;
  } catch (error) {
    return await handleApiFailure(error);
  }
}

export async function retrieveOrganizationsBySlugFromApi(
  slug: string,
): Promise<OrganizationWithRole> {
  await connection();
  const token = await retrieveTokenFromCookie();
  try {
    const { data } = await apiClient.get<OrganizationWithRole>(
      `/organizations/${slug}`,
      {
        headers: {
          Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
        },
        withCredentials: true,
      },
    );
    return data;
  } catch (error) {
    return await handleApiFailure(error);
  }
}
