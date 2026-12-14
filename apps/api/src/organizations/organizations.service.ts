import { Injectable } from '@nestjs/common';
import { DrizzleService } from '../db/drizzle.service.js';
import { randomBytes } from 'crypto';
import slugify from 'slugify';
import {
  organizationMembers,
  organizations,
} from '../db/schema/organizations.js';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { projects } from '../db/schema/projects.js';
import type {
  OrganizationWithMeta,
  OrganizationWithRole,
} from '@fmbase/types';
import { CreateOrganizationDto } from './dto/organization.dto.js';

@Injectable()
export class OrganizationsService {
  constructor(private drizzleService: DrizzleService) {}

  private generateOrganizationSlug(name: string): string {
    const base = slugify(`${name}-org`, { lower: true, strict: true });
    const suffix = randomBytes(3).toString('hex');
    return `${base}-${suffix}`;
  }

  async getMyOrganizations(userId: string): Promise<OrganizationWithMeta[]> {
    const rows = await this.drizzleService.db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        role: organizationMembers.role,
        createdAt: organizations.createdAt,
        updatedAt: organizations.updatedAt,
        projectsCount: sql<number>`cast(count(distinct ${projects.id}) as int)`,
        membersCount: sql<number>`(
          select cast(count(*) as int)
          from organizations_members om
          where om.organization_id = ${organizations.id}
            and om.removed_at is null
        )`,
      })
      .from(organizationMembers)
      .innerJoin(
        organizations,
        eq(organizations.id, organizationMembers.organizationId),
      )
      .leftJoin(projects, eq(projects.organizationId, organizations.id))
      .where(
        and(
          eq(organizationMembers.userId, userId),
          isNull(organizationMembers.removedAt),
        ),
      )
      .groupBy(organizations.id, organizationMembers.role);

    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  /**
   * 详情接口不返回 membersCount / projectsCount，
   * 因此对齐的是 OrganizationWithRole 而不是列表用的 OrganizationWithMeta。
   */
  async getOrganizationBySlug(
    slug: string,
    userId: string,
  ): Promise<OrganizationWithRole | undefined> {
    const [row] = await this.drizzleService.db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        createdAt: organizations.createdAt,
        updatedAt: organizations.updatedAt,
        role: organizationMembers.role,
      })
      .from(organizations)
      .innerJoin(
        organizationMembers,
        and(
          eq(organizationMembers.organizationId, organizations.id),
          eq(organizationMembers.userId, userId),
          isNull(organizationMembers.removedAt),
        ),
      )
      .where(eq(organizations.slug, slug))
      .limit(1);

    if (!row) return undefined;

    return {
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  // 事务：all-or-nothing，串行，一起通过或一起回滚。tx 本身不是事务，也不是连接。它是一个**事务对象**，内部持有一个"指向当前事务所用的那条数据库连接"的引用，并暴露了 .insert() / .select() 等方法。
  async createOrganization(dto: CreateOrganizationDto, userId: string) {
    return await this.drizzleService.db.transaction(async (tx) => {
      const [organization] = await tx
        .insert(organizations)
        .values({
          name: dto.name,
          slug: this.generateOrganizationSlug(dto.name),
        })
        .returning();

      await tx.insert(organizationMembers).values({
        organizationId: organization.id,
        userId,
        role: 'admin',
      });
      return organization;
    });
  }
}
