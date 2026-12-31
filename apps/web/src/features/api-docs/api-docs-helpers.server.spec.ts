import type { Project } from "@fmbase/types";
import { AxiosError, type AxiosResponse } from "axios";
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
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function forbiddenError(): AxiosError {
  const error = new AxiosError("Forbidden");
  error.response = {
    status: 403,
    statusText: "Forbidden",
    data: {},
    headers: {},
    config: { headers: {} },
  } as unknown as AxiosResponse;
  return error;
}

describe("retrieveApiDocsFromApi", () => {
  beforeEach(() => {
    getMock.mockReset();
  });

  it("loads serviceRoleApiKey from the admin-only key endpoint", async () => {
    getMock.mockImplementation((url: string) => {
      if (url.endsWith("/service-role-key")) {
        return Promise.resolve({ data: { serviceRoleApiKey: "service-key" } });
      }
      if (url.endsWith("/tables")) {
        return Promise.resolve({ data: ["products"] });
      }
      return Promise.resolve({ data: project });
    });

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
    expect(getMock).toHaveBeenCalledWith(
      "/organizations/acme/projects/demo/service-role-key",
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  it("still returns endpoint docs when the key endpoint responds 403", async () => {
    getMock.mockImplementation((url: string) => {
      if (url.endsWith("/service-role-key")) {
        return Promise.reject(forbiddenError());
      }
      if (url.endsWith("/tables")) {
        return Promise.resolve({ data: ["products"] });
      }
      return Promise.resolve({ data: project });
    });

    const docs = await retrieveApiDocsFromApi("acme", "demo");

    expect(docs.serviceRoleApiKey).toBeNull();
    expect(docs.anonymousApiKey).toBe("anon-key");
    expect(docs.projectUrl).toBe(project.projectUrl);
    expect(docs.tables).toHaveLength(1);
    expect(docs.tables[0]?.name).toBe("products");
  });

  it("propagates non-403 failures from the key endpoint to handleApiFailure", async () => {
    getMock.mockImplementation((url: string) => {
      if (url.endsWith("/service-role-key")) {
        const error = new AxiosError("Server error");
        error.response = { status: 500 } as unknown as AxiosResponse;
        return Promise.reject(error);
      }
      if (url.endsWith("/tables")) {
        return Promise.resolve({ data: ["products"] });
      }
      return Promise.resolve({ data: project });
    });

    await expect(retrieveApiDocsFromApi("acme", "demo")).rejects.toThrow(
      "Server error",
    );
  });
});
