import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { TableEditorService } from './table-editor.service.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationRoleGuard } from '../common/guards/o-role.guard.js';
import { CreateTableDto } from './dto/table-editor.dto.js';
import { AddColumnDto } from './dto/alter-table.dto.js';

@Controller('organizations/:slug/projects/:projectSlug/tables')
@UseGuards(JwtAuthGuard, OrganizationRoleGuard)
export class TableEditorController {
  constructor(private tableEditorService: TableEditorService) {}

  @Get()
  getTables(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
  ) {
    return this.tableEditorService.getTables(orgSlug, projectSlug);
  }

  @Get(':tableName/info')
  getTableInfo(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Param('tableName') tableName: string,
  ) {
    return this.tableEditorService.getTableInfo(
      orgSlug,
      projectSlug,
      tableName,
    );
  }

  @Get(':tableName')
  getTableRows(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Param('tableName') tableName: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.tableEditorService.getTableRows(
      orgSlug,
      projectSlug,
      tableName,
      limit ? parseInt(limit, 10) : 100,
      offset ? parseInt(offset, 10) : 0,
    );
  }

  @Post()
  createTable(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Body() dto: CreateTableDto,
  ) {
    return this.tableEditorService.createTable(orgSlug, projectSlug, dto);
  }

  @Patch(':tableName/columns')
  addColumn(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Param('tableName') tableName: string,
    @Body()
    dto: AddColumnDto,
  ) {
    return this.tableEditorService.addColumn(
      orgSlug,
      projectSlug,
      tableName,
      dto,
    );
  }

  @Delete('/:tableName/columns/:columnName')
  dropColumn(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Param('tableName') tableName: string,
    @Param('columnName') columnName: string,
  ) {
    return this.tableEditorService.dropColumn(
      orgSlug,
      projectSlug,
      tableName,
      columnName,
    );
  }

  @Delete(':tableName')
  deleteTable(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Param('tableName') tableName: string,
  ) {
    return this.tableEditorService.deleteTable(orgSlug, projectSlug, tableName);
  }

  @Patch(':tableName/rows/:primaryKeyValue')
  updateRow(
    @Param('slug') orgSlug: string,
    @Param('projectSlug') projectSlug: string,
    @Param('tableName') tableName: string,
    @Param('primaryKeyValue') primaryKeyValue: string,
    @Body()
    body: { primaryKeyColumn: string; updates: Record<string, unknown> },
  ) {
    return this.tableEditorService.updateRow(
      orgSlug,
      projectSlug,
      tableName,
      body.primaryKeyColumn,
      primaryKeyValue,
      body.updates,
    );
  }
}
