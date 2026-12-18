import { TableEditorClient } from "@/features/table-editor/table-editor-client";
import {
  retrieveProjectDatabaseSchema,
  retrieveTablesFromApi,
} from "@/features/table-editor/table-editor-helpers.server";

export const instant = false;
export default async function DatabasePage({
  params,
}: {
  params: Promise<{ slug: string; projectSlug: string }>;
}) {
  const { slug, projectSlug } = await params;

  const [tables, databaseSchema] = await Promise.all([
    retrieveTablesFromApi(slug, projectSlug),
    retrieveProjectDatabaseSchema(slug, projectSlug),
  ]);

  return (
    <div className="-mx-6 -mt-6 -mb-6 flex h-[calc(100svh-3rem)] min-h-0 flex-col overflow-hidden">
      <TableEditorClient
        oSlug={slug}
        pSlug={projectSlug}
        databaseSchema={databaseSchema}
        initialTables={tables}
      />
    </div>
  );
}
