/**
 * @fmbase/types —— 前后端共享类型的唯一来源
 *
 * 约定：
 * 1. 只放"跨进程边界"或"跨模块"的形状；单个模块内部的类型留在各自模块里。
 * 2. 会经过 JSON 的类型，日期一律是 string（ISO 8601）。数据库层拿到的是 Date，
 *    必须在返回前显式转换，否则响应形状与这里的声明对不上。
 * 3. 后缀说明这个类型处在链路的哪一段：
 *    - 无后缀            数据库实体（一张表的一行）
 *    - *Input            请求体（前端 → 后端）
 *    - *With*            实体 + 附带信息（后端 → 前端）
 *    - *Summary          列表接口只返回实体的部分字段
 *    - *Payload/*Tokens  进程内契约，不会出现在 HTTP body 里
 * 4. 入参类型有运行时校验（后端 ValidationPipe、前端 zod）；
 *    响应类型只是编译期断言，axios 不会校验服务器真的返回了这些字段。
 */

// ───────────────────────── 领域枚举 ─────────────────────────

/**
 * 组织成员角色。
 * 运行时真值是 @fmbase/constants 的 ORGANIZATION_ROLES，数据库里是 pgEnum
 * 'organizationUserRole'，三处必须手工保持一致。
 */
export type RoleInOrganization = "admin" | "developer";

/** 表编辑器支持的列类型，运行时真值是 @fmbase/constants 的 DATA_TYPE。 */
export type DataType =
  | "text"
  | "integer"
  | "bigint"
  | "boolean"
  | "timestamp"
  | "uuid"
  | "jsonb"
  | "numeric";

// ───────────────────────── 数据库实体 ─────────────────────────

/** users 表的一行。 */
export interface User {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

/** organizations 表的一行。 */
export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * organizations_members 表的一行。
 * 不含 removedAt：被软删除的成员不会出现在任何响应里。
 */
export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  role: RoleInOrganization;
  createdAt: string;
}

/**
 * GET /organizations/:slug/projects/:projectSlug 的普通详情响应。
 * 不含 serviceRoleApiKey：该密钥只由管理员专属接口下发。
 */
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

// ───────────────────────── 请求入参 ─────────────────────────

// auth
export interface RegisterInput {
  email: string;
  password: string;
  name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

// organization
export interface CreateOrganizationInput {
  name: string;
}

// members
export interface InviteMemberInput {
  email: string;
}

export interface UpdateRoleInput {
  role: RoleInOrganization;
}

/** POST /organizations/invites/accept：token 是邮件链接里那串 JWT。 */
export interface AcceptInviteInput {
  token: string;
}

// project
export interface CreateProjectInput {
  name: string;
}

// table editor（写）
/**
 * 建表时要提供的列。
 * 与读方向的 ColumnDefinition 故意不对称，形状由消费方决定：
 * - defaultValue 用 `?`（没填就不传），读方向是 `string | null`（库里有值 / 没有）
 * - 外键拆成两个扁平字符串：表单一个 input 只能给一个值，
 *   而拼 SQL 时正好需要两个标识符
 */
export interface NewColumnInput {
  name: string;
  type: DataType;
  isNullable: boolean;
  isPrimaryKey: boolean;
  defaultValue?: string;
  foreignKeyTable?: string;
  foreignKeyColumn?: string;
}

export interface CreateTableInput {
  name: string;
  columns: NewColumnInput[];
}

/**
 * 给已有表加列（PATCH .../tables/:tableName/columns）。
 * 比 NewColumnInput 少三个字段：可空 / 主键 / 外键不在 ALTER 时处理。
 */
export interface AddColumnInput {
  name: string;
  type: DataType;
  defaultValue?: string;
}

// ───────────────────────── 响应出参 ─────────────────────────

/** GET /organizations/:slug —— 组织 + 当前用户在该组织里的角色。 */
export interface OrganizationWithRole extends Organization {
  role: RoleInOrganization;
}

/** GET /organizations —— 列表项，比详情多两个计数。 */
export interface OrganizationWithMeta extends OrganizationWithRole {
  membersCount: number;
  projectsCount: number;
}

/** GET /organizations/:slug/members —— 成员关系 + 关联的用户。 */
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

/** GET /organizations/:slug/projects —— 列表项，不含密钥与 schema 名。 */
export type ProjectSummary = Pick<
  Project,
  "id" | "name" | "slug" | "projectUrl" | "createdAt" | "updatedAt"
>;

/** GET /organizations/:slug/projects/:projectSlug/service-role-key（仅管理员）。 */
export interface ProjectServiceKey {
  serviceRoleApiKey: string;
}

// table editor（读）
/** GET .../tables/:tableName/info —— 从 information_schema 还原出的列。 */
export interface ColumnDefinition {
  name: string;
  type: DataType;
  isNullable: boolean;
  isPrimaryKey: boolean;
  defaultValue: string | null;
  foreignKey: {
    table: string;
    column: string;
  } | null;
}

export interface TableDefinition {
  name: string;
  columns: ColumnDefinition[];
}

/**
 * GET .../tables/:tableName —— 分页数据 + 总数。
 * rows 只能是 Record<string, unknown>[]：表是用户运行时建的，编译期不知道有哪些列。
 */
export interface TableRows {
  rows: Record<string, unknown>[];
  count: number;
}

// ───────────────────────── 进程内契约 ─────────────────────────

/** access / refresh token 的载荷，JwtAuthGuard 验签后挂到 request.user。 */
export interface JwtPayload {
  sub: string;
  email: string;
}

/** AuthService 签发后写进 Cookie 的令牌对，不会出现在响应体里。 */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

/** 邀请 token 的载荷：后端签发与校验，前端也会解码它来展示邀请信息。 */
export interface InvitePayload {
  email: string;
  organizationId: string;
  organizationName: string;
}

// API DOCS未分类
export interface ProjectApiEndpoint {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  description: string;
  example: string;
}

export interface ProjectApiDocs {
  projectUrl: string;
  anonymousApiKey: string;
  /** 非组织管理员为 null（密钥接口返回 403）。 */
  serviceRoleApiKey: string | null;
  tables: {
    name: string;
    endpoints: ProjectApiEndpoint[];
  }[];
}

export interface ProjectBySlugResponse {
  projects: Project;
  organizations: Organization;
  organizationMembers: OrganizationMember;
}
