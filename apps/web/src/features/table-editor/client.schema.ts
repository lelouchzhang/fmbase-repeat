import { z } from "zod";
import { DATA_TYPE } from "@fmbase/constants";
import {
  AddColumnInput,
  CreateTableInput,
  NewColumnInput,
} from "@fmbase/types";

const hasValue = (value?: string) => value !== undefined && value.trim() !== "";

export const createColumnSchema = z
  .object({
    name: z.string().min(1, "required"),
    type: z.enum(DATA_TYPE),
    isNullable: z.boolean(),
    isPrimaryKey: z.boolean(),
    defaultValue: z.string().optional(),
    foreignKeyTable: z.string().optional(),
    foreignKeyColumn: z.string().optional(),
  })
  .refine(
    (column) =>
      hasValue(column.foreignKeyTable) === hasValue(column.foreignKeyColumn),
    {
      message: "Foreign key table and column must be filled together",
      path: ["foreignKeyColumn"],
    },
  ) satisfies z.ZodType<NewColumnInput>;

export const createTableSchema = z.object({
  name: z.string().min(1, "name is required"),
  columns: z
    .array(createColumnSchema)
    .min(1, "at least one column is required"),
}) satisfies z.ZodType<CreateTableInput>;

export const fetchTableSchema = z.object({
  tableName: z.string().min(1),
});

export const deleteTableSchema = z.object({
  tableName: z.string().min(1),
});

/** 请求体部分，对齐 @fmbase/types 的 AddColumnInput。 */
export const addColumnInputSchema = z.object({
  name: z
    .string()
    .min(1, "column name is required")
    .regex(
      /^[a-zA-Z0-9_]+$/,
      "column name can only contain letters, numbers, and underscores",
    ),
  type: z.enum(DATA_TYPE),
  defaultValue: z.string().optional(),
}) satisfies z.ZodType<AddColumnInput>;

/** 表单比请求体多一个 tableName，它走 URL 参数而不是 body。 */
export const addColumnSchema = addColumnInputSchema.extend({
  tableName: z.string().min(1),
});
