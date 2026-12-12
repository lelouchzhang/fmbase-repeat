export const COOKIE_KEYS = {
  ACCESS_TOKEN: "fenm_access_token",
  REFRESH_TOKEN: "fenm_refresh_token",
} as const;

export const ORGANIZATION_ROLES = {
  ADMIN: "admin",
  DEVELOPER: "developer",
} as const;

export const ORG_ROLE_KEY = "role_in_organization";

export const AUTH_INTENT = {
  LOGIN: "LOGIN",
  REGISTER: "REGISTER",
} as const;

export type AuthIntent = (typeof AUTH_INTENT)[keyof typeof AUTH_INTENT];

// invite
export const MEMBERS_INTENT = {
  INVITE: "INVITE",
  UPDATE_ROLE: "UPDATE_ROLE",
  REMOVE: "REMOVE",
} as const;

export type MembersIntent =
  (typeof MEMBERS_INTENT)[keyof typeof MEMBERS_INTENT];

// projects-manager
export const PROJECT_KEY_ROLES = {
  ANON: "anon",
  SERVICE_ROLE: "service_role",
} as const;

export const PROJECTS_INTENT = {
  CREATE: "CREATE",
} as const;

export type ProjectsIntent =
  (typeof PROJECTS_INTENT)[keyof typeof PROJECTS_INTENT];

// table editor
export const DATA_TYPE = [
  "text",
  "integer",
  "bigint",
  "boolean",
  "timestamp",
  "uuid",
  "jsonb",
  "numeric",
] as const;
