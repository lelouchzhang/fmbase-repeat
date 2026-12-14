"use server";

import { COOKIE_KEYS, TABLE_EDITOR_INTENT } from "@fmbase/constants";
import {
  AddColumnInput,
  CreateTableInput,
  TableDefinition,
  TableRows,
} from "@fmbase/types";
import { tableEditorServerSchema } from "./server.schema";
import { z } from "zod";
import { retrieveTokenFromCookie } from "@/libs/server-utils";
import apiClient from "@/libs/axios";
import { isAxiosError } from "axios";

export type TableEditorActionState = {
  error?: string;
  success?: string;
  tableName?: string;
  tableData?: {
    definition: TableDefinition;
    rows: TableRows["rows"];
    count: TableRows["count"];
  };
};

type TableEditorContext = {
  oSlug: string;
  pSlug: string;
};

function getHeaders(token: string) {
  return {
    headers: {
      Cookie: `${COOKIE_KEYS.ACCESS_TOKEN}=${token}`,
    },
  };
}

function tableEditorPath(oSlug: string, pSlug: string) {
  return `organizations/${oSlug}/projects/${pSlug}/tables`;
}

export async function tableEditorAction(
  { oSlug, pSlug }: TableEditorContext,
  _prev: TableEditorActionState,
  formData: FormData,
): Promise<TableEditorActionState> {
  const raw = Object.fromEntries(formData);
  const parsed = tableEditorServerSchema.safeParse(raw);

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
  const path = tableEditorPath(oSlug, pSlug);
  const headers = getHeaders(token);

  try {
    switch (intent) {
      case TABLE_EDITOR_INTENT.CREATE_TABLE: {
        const { name, columns } = parsed.data;
        const body: CreateTableInput = { name, columns };
        await apiClient.post(path, body, headers);
        return { success: "Table created!", tableName: name };
      }
      case TABLE_EDITOR_INTENT.DELETE_TABLE: {
        const { tableName } = parsed.data;
        await apiClient.delete(`${path}/${tableName}`, headers);
        return { success: "Table deleted!", tableName };
      }
      case TABLE_EDITOR_INTENT.FETCH_TABLE: {
        const { tableName } = parsed.data;
        const [defRes, rowsRes] = await Promise.all([
          apiClient.get<TableDefinition>(`${path}/${tableName}/info`, headers),
          apiClient.get<TableRows>(`${path}/${tableName}?limit=100`, headers),
        ]);
        return {
          tableName,
          tableData: {
            definition: defRes.data,
            rows: rowsRes.data.rows,
            count: rowsRes.data.count,
          },
        };
      }
      case TABLE_EDITOR_INTENT.ADD_COLUMN: {
        const { tableName, name, type, defaultValue } = parsed.data;
        const body: AddColumnInput = {
          name,
          type,
          defaultValue: defaultValue || undefined,
        };
        await apiClient.patch(`${path}/${tableName}/columns`, body, headers);
        return { success: "Column added!", tableName };
      }
    }

  } catch (error) {
    if (isAxiosError<{ message?: string }>(error)) {
      return { error: error.response?.data?.message ?? "Something went wrong" };
    }
    return { error: "Something went wrong" };
  }
}
