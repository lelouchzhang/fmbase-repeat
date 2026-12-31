import type { ProjectApiDocs } from "@fmbase/types";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiDocsClient } from "./api-docs-client";

const docs: ProjectApiDocs = {
  projectUrl: "http://localhost:3000/api/projects/demo",
  anonymousApiKey: "anon-key",
  serviceRoleApiKey: "service-key",
  tables: [
    {
      name: "products",
      endpoints: [
        {
          method: "GET",
          path: "http://localhost:3000/api/projects/demo/rest/products",
          description: "Fetch rows from products.",
          example: "curl http://localhost:3000/api/projects/demo/rest/products",
        },
      ],
    },
  ],
};

describe("ApiDocsClient endpoint card", () => {
  it("uses a native button with aria-expanded as the expand trigger", () => {
    const html = renderToStaticMarkup(
      createElement(ApiDocsClient, { docs }),
    );

    const buttons = html.match(/<button\b[^>]*aria-expanded="false"[^>]*>[\s\S]*?<\/button>/g);
    expect(buttons).toHaveLength(1);
    expect(buttons?.[0]).toContain('type="button"');
    expect(buttons?.[0]).toContain("Fetch rows from products.");
    // 展开触发器内部不能嵌套其他按钮（如示例复制按钮）。
    expect(buttons?.[0]?.match(/<button\b/g)).toHaveLength(1);
  });
});
