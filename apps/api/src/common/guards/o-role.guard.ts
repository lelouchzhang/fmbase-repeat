import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DrizzleService } from '../../db/drizzle.service.js';
import { Reflector } from '@nestjs/core';
import { ORG_ROLE_KEY } from '@fmbase/constants';
import { JwtPayload, RoleInOrganization } from '@fmbase/types';
import { Request } from 'express';
import {
  organizationMembers,
  organizations,
} from '../../db/schema/organizations.js';
import { and, eq, isNull } from 'drizzle-orm';

interface AuthenticetedRequest extends Request {
  user: JwtPayload;
  roleInThisOrg?: RoleInOrganization;
}

/**
 * NestJS的设计模式中，Decorator 负责声明规则，Guard 负责执行规则。
 * Guard 如何读取Decorator 设置的值？使用Reflector👇
 * Reflector 是 NestJS 提供的一个工具，用于读取通过 SetMetadata 设置的元数据。
 * context.getHandler() 返回正在处理请求的controller
 * @example GET /organizations/google/settings -> OrganizationController.prototype.getSettings
 * reflector.get() 是什么？
 * 去当前 Controller Method 上面，寻找 key 为 ORG_ROLE_KEY 的 Metadata，并返回它的 value。
 */
@Injectable()
export class OrganizationRoleGuard implements CanActivate {
  constructor(
    private drizzleService: DrizzleService,
    private reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRole = this.reflector.get<RoleInOrganization>(
      ORG_ROLE_KEY,
      context.getHandler(),
    );
    const request = context.switchToHttp().getRequest<AuthenticetedRequest>();
    const user = request.user;
    const oSlug = request.params['slug'] as string;

    const [member] = await this.drizzleService.db
      .select({ role: organizationMembers.role })
      .from(organizationMembers)
      .innerJoin(
        organizations,
        eq(organizationMembers.organizationId, organizations.id),
      )
      .where(
        and(
          eq(organizations.slug, oSlug),
          eq(organizationMembers.userId, user.sub),
          isNull(organizationMembers.removedAt),
        ),
      )
      .limit(1);

    if (!member) throw new NotFoundException('Organization not found');

    if (requiredRole && member.role !== requiredRole) {
      throw new ForbiddenException('Insufficient permissions');
    }
    request.roleInThisOrg = member.role;
    return true;
  }
}
