import { ProjectApisService } from './project-apis.service.js';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';
import {
  ProjectKeyGuard,
  type ProjectKeyPayload,
} from '../common/guards/project-key.guard.js';
import { PROJECT_KEY_ROLES } from '@fmbase/constants';

type ProjectKeyRequest = ExpressRequest & {
  projectKey?: Partial<ProjectKeyPayload>;
};

@UseGuards(ProjectKeyGuard)
@Controller('projects/:projectSlug/rest')
export class ProjectApisController {
  constructor(private projectApisService: ProjectApisService) {}

  private getProjectKey(req: ProjectKeyRequest): ProjectKeyPayload {
    const payload = req.projectKey;

    if (
      !payload ||
      typeof payload.projectId !== 'string' ||
      typeof payload.role !== 'string'
    ) {
      throw new UnauthorizedException('Invalid API Key');
    }

    return payload as ProjectKeyPayload;
  }

  private assertWriteAccess(req: ProjectKeyRequest): ProjectKeyPayload {
    const payload = this.getProjectKey(req);
    if (payload.role !== PROJECT_KEY_ROLES.SERVICE_ROLE) {
      throw new ForbiddenException(
        'Write operations require the service role key',
      );
    }

    return payload;
  }

  @Get(':table')
  getRows(
    @Req() req: ProjectKeyRequest,
    @Param('projectSlug') projectSlug: string,
    @Param('table') tableName: string,
    @Query() query: Record<string, string>,
  ) {
    const { projectId } = this.getProjectKey(req);
    return this.projectApisService.getRows(
      projectId,
      projectSlug,
      tableName,
      query,
    );
  }

  @Post(':table')
  insertRow(
    @Req() req: ProjectKeyRequest,
    @Param('projectSlug') projectSlug: string,
    @Param('table') tableName: string,
    @Body() body: Record<string, unknown>,
  ) {
    const { projectId } = this.assertWriteAccess(req);
    return this.projectApisService.insertRow(
      projectId,
      projectSlug,
      tableName,
      body,
    );
  }

  @Patch(':table/:id')
  updateRow(
    @Req() req: ProjectKeyRequest,
    @Param('projectSlug') projectSlug: string,
    @Param('table') tableName: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Query() query: Record<string, unknown>,
  ) {
    const { projectId } = this.assertWriteAccess(req);
    return this.projectApisService.updateRow(
      projectId,
      projectSlug,
      tableName,
      id,
      body,
      query,
    );
  }

  // 复合主键表专用：主键值全部走查询参数，路径里不带 :id
  // 例：PATCH /api/projects/:slug/rest/order_items?tenant_id=1&order_id=100
  @Patch(':table')
  updateRowByQueryKey(
    @Req() req: ProjectKeyRequest,
    @Param('projectSlug') projectSlug: string,
    @Param('table') tableName: string,
    @Body() body: Record<string, unknown>,
    @Query() query: Record<string, unknown>,
  ) {
    const { projectId } = this.assertWriteAccess(req);
    return this.projectApisService.updateRow(
      projectId,
      projectSlug,
      tableName,
      undefined,
      body,
      query,
    );
  }

  @Delete(':table/:id')
  deleteRow(
    @Req() req: ProjectKeyRequest,
    @Param('projectSlug') projectSlug: string,
    @Param('table') tableName: string,
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    const { projectId } = this.assertWriteAccess(req);
    return this.projectApisService.deleteRow(
      projectId,
      projectSlug,
      tableName,
      id,
      query,
    );
  }

  // 复合主键表专用：主键值全部走查询参数，路径里不带 :id
  // 例：DELETE /api/projects/:slug/rest/order_items?tenant_id=1&order_id=100
  @Delete(':table')
  deleteRowByQueryKey(
    @Req() req: ProjectKeyRequest,
    @Param('projectSlug') projectSlug: string,
    @Param('table') tableName: string,
    @Query() query: Record<string, unknown>,
  ) {
    const { projectId } = this.assertWriteAccess(req);
    return this.projectApisService.deleteRow(
      projectId,
      projectSlug,
      tableName,
      undefined,
      query,
    );
  }
}
