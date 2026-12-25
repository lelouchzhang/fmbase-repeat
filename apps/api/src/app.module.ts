import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ConfigModule } from '@nestjs/config';
import { DrizzleModule } from './db/drizzle.module.js';
import { AuthModule } from './auth/auth.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { MembersModule } from './members/members.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { TableEditorModule } from './table-editor/table-editor.module.js';
import { ProjectApisModule } from './project-apis/project-api.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DrizzleModule,
    AuthModule,
    OrganizationsModule,
    MembersModule,
    ProjectsModule,
    TableEditorModule,
    ProjectApisModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
