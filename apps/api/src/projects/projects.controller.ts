import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationRoleGuard } from '../common/guards/o-role.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '@fmbase/types';
import { ProjectsService } from './projects.service.js';
import { RequireOrgRole } from '../common/decorators/require-o-role.js';
import { CreateProjectDto } from './dto/project.dto.js';

@Controller('organizations/:slug/projects')
@UseGuards(JwtAuthGuard, OrganizationRoleGuard)
export class ProjectsController {
  constructor(private projectsService: ProjectsService) {}

  @Get()
  getProjects(@Param('slug') slug: string, @CurrentUser() user: JwtPayload) {
    return this.projectsService.getProjectsInorganization(slug, user.sub);
  }

  @Get(':projectSlug')
  getProject(
    @Param('slug') slug: string,
    @Param('projectSlug') projectSlug: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.getProjectsBySlug(slug, projectSlug, user.sub);
  }

  @Get(':projectSlug/service-role-key')
  @RequireOrgRole('admin')
  getServiceRoleApiKey(
    @Param('slug') slug: string,
    @Param('projectSlug') projectSlug: string,
  ) {
    return this.projectsService.getServiceRoleApiKey(slug, projectSlug);
  }

  @Post()
  @RequireOrgRole('admin')
  createProject(@Param('slug') slug: string, @Body() dto: CreateProjectDto) {
    return this.projectsService.createProject(slug, dto);
  }
}
