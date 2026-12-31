import type { Project } from "@fmbase/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.fn();

vi.mock("@/libs/axios", () => ({
  default: { get: (...args: unknown[]) => getMock(...args) },
}));
vi.mock("@/libs/server-utils", () => ({
  retrieveTokenFromCookie: vi.fn().mockResolvedValue("test-token"),
}));
vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));

import { retrieveApiDocsFromApi } from "./api-docs-helpers.server";

const project: Project = {
  id: "p1",
  organizationId: "o1",
  name: "Demo",
  slug: "demo",
  databaseSchema: "schema_demo",
  projectUrl: "http://localhost:3000/api/projects/demo",
  anonymousApiKey: "anon-key",
  serviceRoleApiKey: "service-key",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("retrieveApiDocsFromApi", () => {
  beforeEach(() => {
    getMock.mockReset();
  });

  it("reads keys and url from the flat Project response returned by the API", async () => {
    getMock
      .mockResolvedValueOnce({ data: project })
      .mockResolvedValueOnce({ data: ["products"] });

    const docs = await retrieveApiDocsFromApi("acme", "demo");

    expect(docs).toEqual({
      projectUrl: "http://localhost:3000/api/projects/demo",
      anonymousApiKey: "anon-key",
      serviceRoleApiKey: "service-key",
      tables: [
        {
          name: "products",
          endpoints: expect.arrayContaining([
            expect.objectContaining({
              example: expect.stringContaining(
                "http://localhost:3000/api/projects/demo/rest/products",
              ),
            }),
          ]),
        },
      ],
    });
  });
});
