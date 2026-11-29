export interface User {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RoleInOrganization = "admin" | "developer";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  role: RoleInOrganization;
  createdAt: string;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  databaseSchema: string;
  projectUrl: string;
  anonymousApiKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface JwtPayload {
  sub: string;
  email: string;
}

export interface CreateOrganizationInput {
  name: string;
}

export interface OrganizationWithMeta extends Organization {
  membersCount: number;
  projectsCount: number;
  role: RoleInOrganization;
}

// invite
export interface InvitePayload {
  email: string;
  organizationId: string;
  organizationName: string;
}

export interface OrganizationMemberWithUser {
  id: string;
  role: RoleInOrganization;
  createdAt: string;
  user: {
    id: string;
    name: string | null;
    email: string;
    avatarUrl: string | null;
  };
}

export interface InviteMemberInput {
  email: string;
}

export interface UpdateRoleInput {
  role: RoleInOrganization;
}

// project
export interface CreateProjectInput {
  name: string;
}

export interface ProjectWithOrganization extends Project {
  organization: Pick<Organization, "id" | "name" | "slug">;
}
