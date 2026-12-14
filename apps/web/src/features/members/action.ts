"use server";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import { membersServerSchema } from "./server.schema";
import { z } from "zod";
import { COOKIE_KEYS, MEMBERS_INTENT } from "@fmbase/constants";
import apiClient from "@/libs/axios";
import { isAxiosError } from "axios";
import { revalidatePath } from "next/cache";

export type MembersActionState = {
  error?: string;
  success?: string;
};

export async function membersAction(
  { slug }: { slug: string },
  _prev: MembersActionState,
  formdata: FormData,
): Promise<MembersActionState> {
  const raw = Object.fromEntries(formdata);
  const parsed = membersServerSchema.safeParse(raw);

  if (!parsed.success) {
    const flat = z.flattenError(parsed.error);
    return {
      error:
        flat.formErrors[0] ??
        Object.values(flat.fieldErrors).flat()[0] ??
        "Invalid form input",
    };
  }

  const token = await retrieveTokenFromCookie();
  const { intent } = parsed.data;

  try {
    switch (intent) {
      case MEMBERS_INTENT.INVITE: {
        const { email } = parsed.data;
        await apiClient.post(
          `/organizations/${slug}/invites`,
          { email },
          { headers: { Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}` } },
        );
        revalidatePath(`/organizations/${slug}/settings/members`);
        return { success: "Invite sent!" };
      }

      case MEMBERS_INTENT.UPDATE_ROLE: {
        const { memberId, role } = parsed.data;
        await apiClient.patch(
          `/organizations/${slug}/members/${memberId}/role`,
          { role },
          { headers: { Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}` } },
        );
        revalidatePath(`/organizations/${slug}/settings/members`);
        return { success: "Role updated" };
      }

      case MEMBERS_INTENT.REMOVE: {
        const { memberId } = parsed.data;
        await apiClient.delete(`/organizations/${slug}/members/${memberId}`, {
          headers: { Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}` },
        });
        revalidatePath(`/organizations/${slug}/settings/members`);
        return { success: "Member removed" };
      }
    }
  } catch (error) {
    if (isAxiosError<{ message?: string }>(error)) {
      return { error: error.response?.data?.message ?? "Something went wrong" };
    }
    return { error: "Something went wrong" };
  }
}
