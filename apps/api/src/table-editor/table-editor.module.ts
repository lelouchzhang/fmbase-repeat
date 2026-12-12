import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { TableEditorService } from './table-editor.service.js';
import { OrganizationRoleGuard } from '../common/guards/o-role.guard.js';
import { TableEditorController } from './table-editor.controller.js';

@Module({
  imports: [AuthModule],
  providers: [TableEditorService, OrganizationRoleGuard],
  controllers: [TableEditorController],
})
export class TableEditorModule {}
