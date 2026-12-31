import { TopNav } from "@/components/top-nav";
import { retrieveProjectsFromApi } from "@/features/projects/project-helpers.server";

export const instant = false;

export default async function OrgnationLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const projects = await retrieveProjectsFromApi(slug);

  return (
    <>
      <TopNav projects={projects} />
      <main className="flex-1 overflow-y-auto p-6">{children}</main>
    </>
  );
}
