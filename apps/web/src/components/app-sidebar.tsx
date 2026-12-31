"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
  Home,
  Table2,
  ShieldCheck,
  FolderOpen,
  Code2,
  Radio,
  Building2,
  ChevronsUpDown,
  Plus,
  Check,
  LogOut,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { signout } from "@/features/auth/signout";
import { OrganizationWithMeta } from "@fmbase/types";

const navItems = [
  { icon: Home, label: "Home", segment: "projects", projectScoped: false },
  { icon: Table2, label: "Database", segment: "database", projectScoped: true },
  { icon: ShieldCheck, label: "Auth", segment: "auth", projectScoped: true },
  { icon: FolderOpen, label: "Storage", segment: "storage", projectScoped: true },
  { icon: Code2, label: "API", segment: "api", projectScoped: true },
  { icon: Radio, label: "Realtime", segment: "realtime", projectScoped: true },
];

interface AppSidebarProps {
  organizations: OrganizationWithMeta[];
  user: { email: string; name: string | null };
}
export function AppSidebar({ organizations, user }: AppSidebarProps) {
  const pathname = usePathname();
  const params = useParams<{ slug: string; projectSlug: string }>();

  const currentOrganization =
    organizations.find((o) => o.slug === params?.slug) ?? organizations[0];
  const settingsOrgSlug = params?.slug ?? currentOrganization?.slug;
  const settingsHref = settingsOrgSlug
    ? `/organizations/${settingsOrgSlug}/settings/members`
    : "/organizations";

  return (
    <Sidebar collapsible="icon">
      {/* ── Header — org switcher ─────────────────────────────────── */}
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <SidebarMenuButton
                    size="lg"
                    className="data-[state=open]:bg-sidebar-accent"
                  />
                }
              >
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <Building2 size={16} />
                </div>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-semibold">
                    {currentOrganization.name}
                  </span>
                  <span className="text-xs text-muted-foreground capitalize">
                    {currentOrganization.role}
                  </span>
                </div>
                <ChevronsUpDown className="ml-auto" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-popper-anchor-width]"
                align="start"
              >
                {organizations.map((o) => (
                  <DropdownMenuItem
                    key={o.id}
                    render={
                      <Link
                        key={o.id}
                        href={`/organizations/${o.slug}/projects`}
                        className="flex items-center justify-between"
                      />
                    }
                  >
                    <span>{o.name}</span>
                    {o.slug === params?.slug && <Check size={14} />}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href="/organizations" />}>
                  All organizations
                </DropdownMenuItem>
                <DropdownMenuItem
                  render={
                    <Link
                      href="/organizations/new"
                      className="flex items-center gap-1.5"
                    />
                  }
                >
                  <Plus size={14} />
                  New organization
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      {/* ── Content — nav items ───────────────────────────────────── */}
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map(({ icon: Icon, label, segment, projectScoped }) => {
                const orgSlug = params?.slug ?? currentOrganization?.slug;
                const href =
                  projectScoped && orgSlug && params?.projectSlug
                    ? `/organizations/${orgSlug}/${params.projectSlug}/${segment}`
                    : orgSlug
                      ? `/organizations/${orgSlug}/projects`
                      : "/organizations";
                const isActive =
                  (!projectScoped || Boolean(params?.projectSlug)) &&
                  pathname === href;

                return (
                  <SidebarMenuItem key={label}>
                    <SidebarMenuButton
                      isActive={isActive}
                      tooltip={label}
                      render={<Link href={href} />}
                    >
                      <Icon />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* ── Footer — user menu ────────────────────────────────────── */}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <SidebarMenuButton
                    size="lg"
                    className="data-[state=open]:bg-sidebar-accent"
                  />
                }
              >
                <Avatar className="size-8 rounded-lg">
                  <AvatarFallback className="rounded-lg">
                    {(user.name ?? user.email).charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-semibold">Account</span>
                  <span className="text-xs text-muted-foreground truncate">
                    {user.name ?? "Account"}
                  </span>
                </div>
                <ChevronsUpDown className="ml-auto" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-popper-anchor-width]"
                side="top"
                align="start"
              >
                <DropdownMenuItem render={<Link href={settingsHref} />}>
                  Settings
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  // nativeButton={true}

                  render={
                    <form
                      action={signout}
                      onSelect={(event) => event.preventDefault()}
                    >
                      <button
                        type="submit"
                        className="flex items-center gap-1.5 text-destructive text-sm"
                      >
                        <LogOut size={14} />
                        Sign out
                      </button>
                    </form>
                  }
                ></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
