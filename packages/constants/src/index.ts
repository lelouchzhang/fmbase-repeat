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

export const TABLE_EDITOR_INTENT = {
  CREATE_TABLE: "CREATE_TABLE",
  DELETE_TABLE: "DELETE_TABLE",
  FETCH_TABLE: "FETCH_TABLE",
  ADD_COLUMN: "ADD_COLUMN",
} as const;

export type TableEditorIntent =
  (typeof TABLE_EDITOR_INTENT)[keyof typeof TABLE_EDITOR_INTENT];

// api_docs
export const RESERVED_QUERY_PARAMS = new Set([
  "select",
  "order",
  "limit",
  "offset",
]);

export const FILTER_OPERATORS = {
  eq: "=",
  neq: "!=",
  gt: ">",
  lt: "<",
  gte: ">=",
  lte: "<=",
  like: "LIKE",
  ilike: "ILIKE",
  is: "IS",
} as const;

export type FilterOperator = keyof typeof FILTER_OPERATORS;
