import { ORG_ROLE_KEY } from '@fmbase/constants';
import { RoleInOrganization } from '@fmbase/types';

import { SetMetadata } from '@nestjs/common';

/**
 * @name SetMetadata 是 NestJS 提供的一个装饰器工厂,作用是 给某个 Class 或 Method 添加一份元数据（Metadata），然后这个装饰器会把一份元数据关联到 getSettings 这个方法上。
 * @example Controller Method -> getSettings():{KEY:ORG_ROLE_KEY,VALUE:ADMIN} 不是校验，而是声明这个接口需要ADMIN角色。
 * @explain Decorator 负责声明规则，Guard 负责执行规则。
 */
export const RequireOrgRole = (role: RoleInOrganization) =>
  SetMetadata(ORG_ROLE_KEY, role);
