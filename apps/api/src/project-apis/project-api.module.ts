import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ProjectApisService } from './project-apis.service.js';
import { ProjectApisController } from './project-apis.controller.js';
import { ProjectKeyGuard } from '../common/guards/project-key.guard.js';

@Module({
  imports: [JwtModule.register({})],
  providers: [ProjectApisService, ProjectKeyGuard],
  controllers: [ProjectApisController],
})
export class ProjectApisModule {}
