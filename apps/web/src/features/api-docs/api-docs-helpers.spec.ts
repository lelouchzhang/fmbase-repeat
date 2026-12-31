import { describe, expect, it } from "vitest";
import { buildEndPoints } from "./api-docs-helpers";

describe("buildEndPoints", () => {
  const baseUrl = "http://localhost:3000/api/projects/my-proj";
  const endpoints = buildEndPoints(baseUrl, "products");

  it("builds rest URLs that match the backend route prefix", () => {
    for (const endpoint of endpoints) {
      expect(endpoint.example).toContain(
        "http://localhost:3000/api/projects/my-proj/rest/products",
      );
      expect(endpoint.example).not.toContain("/organizations/");
    }
  });

  it("does not hardcode a created_at order column in the list example", () => {
    const listExample = endpoints[0].example;
    expect(listExample).toContain("limit=10");
    expect(listExample).not.toContain("created_at");
  });

  it("uses explicit placeholders instead of assumed name/price columns", () => {
    for (const endpoint of endpoints.slice(1)) {
      expect(endpoint.example).not.toMatch(/\b(name|price|Shirt|T-Shirt|Hoodie)\b/);
    }
  });

  it("keeps Bearer auth and bash line continuations in curl examples", () => {
    for (const endpoint of endpoints) {
      expect(endpoint.example).toContain("\\\n  -H \"Authorization: Bearer ");
    }
  });
});
