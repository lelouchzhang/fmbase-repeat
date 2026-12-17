import { AxiosError, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { resolveApiFailure } from "./api-failure";

function axiosFailure(status?: number): AxiosError {
  const error = new AxiosError(`Request failed with status code ${status}`);
  if (status !== undefined) {
    error.response = {
      status,
      statusText: "",
      data: {},
      headers: {},
      config: { headers: {} },
    } as unknown as AxiosResponse;
  }
  return error;
}

describe("resolveApiFailure", () => {
  it("sends an expired session back to login", () => {
    expect(resolveApiFailure(axiosFailure(401))).toEqual({ kind: "login" });
  });

  it("treats insufficient organization role as forbidden", () => {
    expect(resolveApiFailure(axiosFailure(403))).toEqual({
      kind: "forbidden",
    });
  });

  it("treats a missing organization or project as not-found", () => {
    expect(resolveApiFailure(axiosFailure(404))).toEqual({
      kind: "not-found",
    });
  });

  it("rethrows server errors instead of redirecting", () => {
    expect(resolveApiFailure(axiosFailure(500))).toEqual({ kind: "rethrow" });
    expect(resolveApiFailure(axiosFailure(502))).toEqual({ kind: "rethrow" });
  });

  it("rethrows transport failures that never got a response", () => {
    const error = new AxiosError("Network Error", "ERR_NETWORK");
    expect(resolveApiFailure(error)).toEqual({ kind: "rethrow" });
  });

  it("rethrows anything that is not an axios error", () => {
    expect(resolveApiFailure(new Error("boom"))).toEqual({ kind: "rethrow" });
    expect(resolveApiFailure("boom")).toEqual({ kind: "rethrow" });
    expect(resolveApiFailure(undefined)).toEqual({ kind: "rethrow" });
  });
});
