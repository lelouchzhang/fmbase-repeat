import { JwtService } from '@nestjs/jwt';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DrizzleService } from '../db/drizzle.service.js';
import slugify from 'slugify';
import { randomBytes } from 'crypto';
import { projects } from '../db/schema/projects.js';
import {
  organizationMembers,
  organizations,
} from '../db/schema/organizations.js';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { CreateProjectDto } from './dto/project.dto.js';
import { PROJECT_KEY_ROLES } from '@fmbase/constants';
import type {
  Project,
  ProjectServiceKey,
  ProjectSummary,
} from '@fmbase/types';
import { PgTransaction } from 'drizzle-orm/pg-core';

/**
 * 项目对外 REST 基地址，对应后端路由 /api/projects/:projectSlug/rest/:table。
 * API_URL 可能不带 /api（如 http://localhost:3000）或已带 /api，这里统一规范化。
 */
export function buildProjectUrl(
  apiUrl: string,
  projectSlug: string,
): string {
  const trimmed = apiUrl.trim().replace(/\/+$/, '');
  const base = trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
  return `${base}/projects/${encodeURIComponent(projectSlug)}`;
}

@Injectable()
export class ProjectsService {
  constructor(
    private configService: ConfigService,
    private jwtService: JwtService,
    private drizzleService: DrizzleService,
  ) {}

  // utils
  private generateProjectSlug(name: string): string {
    const base = slugify(name, { lower: true, strict: true });
    const suffix = randomBytes(3).toString('hex');
    return `${base}-${suffix}`;
  }

  private generateDbSchema(): string {
    return `proj_${randomBytes(4).toString('hex')}`;
  }

  private signProjectKey(projectId: string, role: string): string {
    return this.jwtService.sign(
      { projectId, role },
      {
        secret: this.configService.get<string>('JWT_PROJECT_KEY_SECRET'),
        expiresIn: '100y',
      },
    );
  }

  /**
   * @description 把[generateDbSchema]中生成的名字真正建成 PostgreSQL schema
   * CREATE SCHEMA IF NOT EXISTS：幂等创建
   * sql.identifier(dbSchema)：关键的安全点。
   * tx：在事务中创建schema，避免分步创建失败时留下孤儿 schema
   */
  private async provisionSchema(
    dbSchema: string,
    tx: PgTransaction<any, any, any>,
  ) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(dbSchema)) {
      throw new Error(`Invalid schema name: ${dbSchema}`);
    }
    await tx.execute(
      sql`CREATE SCHEMA IF NOT EXISTS ${sql.identifier(dbSchema)}`,
    );
  }

  /** 列表接口只返回 ProjectSummary：不带 organizationId / databaseSchema / 任何密钥。 */
  async getProjectsInorganization(
    orgSlug: string,
    userId: string,
  ): Promise<ProjectSummary[]> {
    const rows = await this.drizzleService.db
      .select({
        id: projects.id,
        name: projects.name,
        slug: projects.slug,
        projectUrl: projects.projectUrl,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .innerJoin(
        organizationMembers,
        and(
          eq(organizations.id, organizationMembers.organizationId),
          eq(organizationMembers.userId, userId),
          isNull(organizationMembers.removedAt),
        ),
      )
      .where(eq(organizations.slug, orgSlug));

    return rows.map((row) => ({
      ...row,
      projectUrl: buildProjectUrl(
        this.configService.get<string>('API_URL') ?? '',
        row.slug,
      ),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async getProjectsBySlug(
    orgSlug: string,
    projectSlug: string,
    userId: string,
  ): Promise<Project> {
    const [row] = await this.drizzleService.db
      .select({
        id: projects.id,
        organizationId: projects.organizationId,
        name: projects.name,
        slug: projects.slug,
        databaseSchema: projects.databaseSchema,
        projectUrl: projects.projectUrl,
        anonymousApiKey: projects.anonymousApiKey,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .innerJoin(
        organizationMembers,
        and(
          eq(organizations.id, organizationMembers.organizationId),
          eq(organizationMembers.userId, userId),
          isNull(organizationMembers.removedAt),
        ),
      )
      .where(
        and(eq(organizations.slug, orgSlug), eq(projects.slug, projectSlug)),
      )
      .limit(1);

    if (!row) throw new NotFoundException('Project not found');

    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      slug: row.slug,
      databaseSchema: row.databaseSchema,
      projectUrl: buildProjectUrl(
        this.configService.get<string>('API_URL') ?? '',
        row.slug,
      ),
      anonymousApiKey: row.anonymousApiKey,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** 仅组织管理员可读取（由 controller 的 OrganizationRoleGuard 校验）。 */
  async getServiceRoleApiKey(
    orgSlug: string,
    projectSlug: string,
  ): Promise<ProjectServiceKey> {
    const [row] = await this.drizzleService.db
      .select({ serviceRoleApiKey: projects.serviceRoleApiKey })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(
        and(eq(organizations.slug, orgSlug), eq(projects.slug, projectSlug)),
      )
      .limit(1);

    if (!row) throw new NotFoundException('Project not found');

    return { serviceRoleApiKey: row.serviceRoleApiKey };
  }

  async createProject(
    orgSlug: string,
    dto: CreateProjectDto,
  ): Promise<Project & ProjectServiceKey> {
    const [organization] = await this.drizzleService.db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, orgSlug))
      .limit(1);
    if (!organization) throw new NotFoundException('Organization not found');

    const projectSlug = this.generateProjectSlug(dto.name);
    const dbSchema = this.generateDbSchema();
    const projectUrl = buildProjectUrl(
      this.configService.get<string>('API_URL') ?? '',
      projectSlug,
    );

    const updated = await this.drizzleService.db.transaction(async (tx) => {
      await this.provisionSchema(dbSchema, tx);
      const [project] = await tx
        .insert(projects)
        .values({
          organizationId: organization.id,
          name: dto.name,
          slug: projectSlug,
          databaseSchema: dbSchema,
          projectUrl: projectUrl,
          anonymousApiKey: '',
          serviceRoleApiKey: '',
        })
        .returning();
      const anonymousApiKey = this.signProjectKey(
        project.id,
        PROJECT_KEY_ROLES.ANON,
      );
      const serviceRoleApiKey = this.signProjectKey(
        project.id,
        PROJECT_KEY_ROLES.SERVICE_ROLE,
      );

      const [updatedProject] = await tx
        .update(projects)
        .set({
          anonymousApiKey: anonymousApiKey,
          serviceRoleApiKey: serviceRoleApiKey,
        })
        .where(eq(projects.id, project.id))
        .returning();

      return updatedProject;
    });

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      name: updated.name,
      slug: updated.slug,
      databaseSchema: updated.databaseSchema,
      projectUrl: updated.projectUrl,
      anonymousApiKey: updated.anonymousApiKey,
      serviceRoleApiKey: updated.serviceRoleApiKey,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }
}
