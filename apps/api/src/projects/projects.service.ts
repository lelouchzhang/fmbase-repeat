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
import type { Project, ProjectSummary } from '@fmbase/types';
import { PgTransaction } from 'drizzle-orm/pg-core';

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
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  /**
   * 详情接口对齐共享类型 Project。
   * 显式列出字段而不是 select()：整行会带上 serviceRoleKey，
   * 而 Project 故意不含它——密钥只留在后端。
   */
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
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async createProject(
    orgSlug: string,
    dto: CreateProjectDto,
  ): Promise<Project> {
    const [organization] = await this.drizzleService.db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, orgSlug))
      .limit(1);
    if (!organization) throw new NotFoundException('Organization not found');

    const projectSlug = this.generateProjectSlug(dto.name);
    const dbSchema = this.generateDbSchema();
    const projectUrl = `${this.configService.get<string>(
      'API_URL',
    )}/organizations/${orgSlug}/projects/${projectSlug}`;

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
          serviceRoleKey: '',
        })
        .returning();
      const anonymousApiKey = this.signProjectKey(
        project.id,
        PROJECT_KEY_ROLES.ANON,
      );
      const serviceRoleKey = this.signProjectKey(
        project.id,
        PROJECT_KEY_ROLES.SERVICE_ROLE,
      );

      const [updatedProject] = await tx
        .update(projects)
        .set({
          anonymousApiKey: anonymousApiKey,
          serviceRoleKey: serviceRoleKey,
        })
        .where(eq(projects.id, project.id))
        .returning();

      return updatedProject;
    });

    // 同样不返回 serviceRoleKey，日期转成 ISO 字符串以符合共享类型 Project
    return {
      id: updated.id,
      organizationId: updated.organizationId,
      name: updated.name,
      slug: updated.slug,
      databaseSchema: updated.databaseSchema,
      projectUrl: updated.projectUrl,
      anonymousApiKey: updated.anonymousApiKey,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }
}
