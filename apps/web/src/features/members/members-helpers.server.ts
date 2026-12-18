import apiClient from "@/libs/axios";
import { handleApiFailure } from "@/libs/api-failure.server";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { COOKIE_KEYS } from "@fmbase/constants";
import { OrganizationMemberWithUser } from "@fmbase/types";
import { connection } from "next/server";

export async function retrieveMembersFromApi(
  slug: string,
): Promise<OrganizationMemberWithUser[]> {
  const token = await retrieveTokenFromCookie();
  await connection();

  try {
    const { data } = await apiClient.get<OrganizationMemberWithUser[]>(
      `/organizations/${slug}/members`,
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
