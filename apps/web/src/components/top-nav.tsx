"use client";

import { ProjectSummary } from "@fmbase/types";
import { useParams } from "next/navigation";
import { SidebarTrigger } from "./ui/sidebar";
import { Separator } from "./ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Button } from "./ui/button";
import { Check, ChevronsUpDown } from "lucide-react";
import Link from "next/link";

interface TopNavProps {
  projects: ProjectSummary[];
}

export function TopNav({ projects }: TopNavProps) {
  // useParams：返回当前 URL 匹配出的所有动态段的完整对象
  const params = useParams<{ slug: string; projectSlug: string }>();
  const currentProject = projects.find((p) => p.slug === params?.projectSlug);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 h-4" />

      {params?.slug && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 font-normal"
              />
            }
          >
            <span className="text-sm">
              {currentProject?.name ?? "Select project"}
            </span>
            <ChevronsUpDown size={12} className="text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {projects.map((project) => (
              <DropdownMenuItem
                key={project.id}
                render={
                  <Link
                    href={`/organizations/${params.slug}/${project.slug}/database`}
                    className="flex items-center justify-between"
                  />
                }
              >
                <span>{project.name}</span>
                {project.slug === params?.projectSlug && (
                  <Check size={14} className="text-muted-foreground" />
                )}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              render={
                <Link href={`/organizations/${params.slug}/projects`}></Link>
              }
            >
              All projects
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </header>
  );
}
