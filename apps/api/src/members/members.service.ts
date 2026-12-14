import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DrizzleService } from '../db/drizzle.service.js';
import {
  organizationMembers,
  organizations,
} from '../db/schema/organizations.js';
import { and, eq, isNull } from 'drizzle-orm';
import { users } from '../db/schema/users.js';
import type { OrganizationMemberWithUser } from '@fmbase/types';
import { UpdateRoleInOrganizationDto } from './dto/member.dto.js';

@Injectable()
export class MembersService {
  constructor(private drizzleService: DrizzleService) {}

  /**
   * 返回值显式对齐 @fmbase/types 的 OrganizationMemberWithUser：
   * - user.avatarUrl 与共享类型同名（此前误写为 avatar，前端取不到）
   * - createdAt 在这里就转成 ISO 字符串，与"过 JSON 一律 string"的约定一致
   */
  async getMembers(oSlug: string): Promise<OrganizationMemberWithUser[]> {
    const rows = await this.drizzleService.db
      .select({
        id: organizationMembers.id,
        role: organizationMembers.role,
        createdAt: organizationMembers.createdAt,
        user: {
          id: users.id,
          name: users.name,
          email: users.email,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(organizationMembers)
      .innerJoin(
        organizations,
        eq(organizationMembers.organizationId, organizations.id),
      )
      .innerJoin(users, eq(organizationMembers.userId, users.id))
      .where(
        and(
          eq(organizations.slug, oSlug),
          isNull(organizationMembers.removedAt),
        ),
      );

    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async updateRole(
    oSlug: string,
    memberId: string,
    dto: UpdateRoleInOrganizationDto,
  ) {
    if (dto.role === 'developer') {
      await this.dontRemoveLastAdmin(oSlug, memberId);
    }

    const [updated] = await this.drizzleService.db
      .update(organizationMembers)
      .set({ role: dto.role })
      .where(eq(organizationMembers.id, memberId))
      .returning();
    if (!updated) throw new NotFoundException('Member not found');
    return updated;
  }

  async removeMember(oSlug: string, memberId: string) {
    await this.dontRemoveLastAdmin(oSlug, memberId);

    const [updated] = await this.drizzleService.db
      .update(organizationMembers)
      .set({ removedAt: new Date() })
      .where(eq(organizationMembers.id, memberId))
      .returning();
    if (!updated) throw new NotFoundException('Member not found');
    return { message: 'Member removed successfully' };
  }

  private async dontRemoveLastAdmin(oSlug: string, memberId: string) {
    const admins = await this.drizzleService.db
      .select({ id: organizationMembers.id })
      .from(organizationMembers)
      .innerJoin(
        organizations,
        eq(organizationMembers.organizationId, organizations.id),
      )
      .where(
        and(
          eq(organizations.slug, oSlug),
          eq(organizationMembers.role, 'admin'),
          isNull(organizationMembers.removedAt),
        ),
      );
    const targetIsAdmin = admins.some((a) => a.id === memberId);
    if (targetIsAdmin && admins.length === 1) {
      throw new BadRequestException('You cannot remove the last admin');
    }
  }
}
