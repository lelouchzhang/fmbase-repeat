import { ORGANIZATION_ROLES } from '@fmbase/constants';
import type {
  AcceptInviteInput,
  InviteMemberInput,
  RoleInOrganization,
  UpdateRoleInput,
} from '@fmbase/types';
import { IsEmail, IsEnum, IsString, MinLength } from 'class-validator';

export class UpdateRoleInOrganizationDto implements UpdateRoleInput {
  @IsEnum(ORGANIZATION_ROLES)
  role: RoleInOrganization;
}

export class InviteMemberDto implements InviteMemberInput {
  @IsEmail()
  email: string;
}

export class AcceptInviteDto implements AcceptInviteInput {
  @IsString()
  @MinLength(10)
  token: string;
}
