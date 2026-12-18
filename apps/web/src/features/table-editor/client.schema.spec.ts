import { describe, expect, it } from "vitest";
import { createTableSchema } from "./client.schema";

const makeBody = (foreignKey: Record<string, unknown>) => ({
  name: "example",
  columns: [
    {
      name: "user_id",
      type: "bigint",
      isNullable: false,
      isPrimaryKey: false,
      ...foreignKey,
    },
  ],
});

describe("createTableSchema foreign key validation", () => {
  it("accepts when both foreign key fields are omitted", () => {
    expect(createTableSchema.safeParse(makeBody({})).success).toBe(true);
  });

  it("accepts when both foreign key fields are empty strings", () => {
    expect(
      createTableSchema.safeParse(
        makeBody({ foreignKeyTable: "", foreignKeyColumn: "" }),
      ).success,
    ).toBe(true);
  });

  it("accepts when both foreign key fields have values", () => {
    expect(
      createTableSchema.safeParse(
        makeBody({ foreignKeyTable: "users", foreignKeyColumn: "id" }),
      ).success,
    ).toBe(true);
  });

  it("rejects when only foreignKeyTable has a value", () => {
    expect(
      createTableSchema.safeParse(
        makeBody({ foreignKeyTable: "users", foreignKeyColumn: "" }),
      ).success,
    ).toBe(false);
    expect(
      createTableSchema.safeParse(makeBody({ foreignKeyTable: "users" }))
        .success,
    ).toBe(false);
  });

  it("rejects when only foreignKeyColumn has a value", () => {
    expect(
      createTableSchema.safeParse(
        makeBody({ foreignKeyTable: "", foreignKeyColumn: "id" }),
      ).success,
    ).toBe(false);
    expect(
      createTableSchema.safeParse(makeBody({ foreignKeyColumn: "id" })).success,
    ).toBe(false);
  });
});
