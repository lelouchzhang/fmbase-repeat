import { ProjectApiEndpoint } from "@fmbase/types";

export function buildEndPoints(
  projectApiBaseUrl: string,
  tableName: string,
): ProjectApiEndpoint[] {
  // 把一个字符串编码成可安全放进 URL 片段或参数的值，component指“部分” -> URI部分
  const base = `${projectApiBaseUrl}/rest/${encodeURIComponent(tableName)}`;
  const anonAuth = '-H "Authorization: Bearer <anon_key>"';
  const serviceAuth = '-H "Authorization: Bearer <service_role_key>"';
  const jsonHeaders = `${serviceAuth} \\\n  -H "Content-Type: application/json"`;

  return [
    {
      method: "GET",
      path: base,
      description: `Fetch rows from ${tableName}. Supports select, filters, order and limit/offset (limit 1-1000, default 100). Anon key OK.`,
      example: `curl "${base}?limit=10" \\\n  ${anonAuth}`,
    },
    {
      method: "GET",
      path: `${base}?col=eq.value`,
      description:
        "Filter rows with <column>=operator.value (one condition per column). Operators: eq, neq, gt, gte, lt, lte, like, ilike, is. Replace <column> and <value>.",
      example: `curl "${base}?<column>=eq.<value>" \\\n  ${anonAuth}`,
    },
    {
      method: "POST",
      path: base,
      description: `Insert a row into ${tableName}. Requires service role key. Replace <column> with a real column name.`,
      example: `curl -X POST "${base}" \\\n  ${jsonHeaders} \\\n  -d '{"<column>":"value"}'`,
    },
    {
      method: "PATCH",
      path: `${base}/:id`,
      description: `Update a row by primary key in ${tableName}. Replace <id> with the primary key value; for composite keys pass key columns as query params (e.g. ?tenant_id=1&order_id=100) instead of /:id. Requires service role key.`,
      example: `curl -X PATCH "${base}/<id>" \\\n  ${jsonHeaders} \\\n  -d '{"<column>":"value"}'`,
    },
    {
      method: "DELETE",
      path: `${base}/:id`,
      description: `Delete a row by primary key from ${tableName}. Replace <id> with the primary key value; for composite keys pass key columns as query params instead of /:id. Requires service role key.`,
      example: `curl -X DELETE "${base}/<id>" \\\n  ${serviceAuth}`,
    },
  ];
}
