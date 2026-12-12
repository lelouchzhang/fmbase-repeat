import { DATA_TYPE } from '@fmbase/constants';
import type {
  CreateTableDefinition,
  DataTypes,
  NewColumnDefinition,
} from '@fmbase/types';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsString,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateColumnDto implements NewColumnDefinition {
  @IsString()
  @MinLength(1)
  name: string;

  @IsIn(DATA_TYPE)
  type: DataTypes;

  @IsBoolean()
  isNullable: boolean;

  @IsBoolean()
  isPrimaryKey: boolean;

  @IsString()
  defaultValue?: string;

  @IsString()
  foreignKeyTable?: string;

  @IsString()
  foreignKeyColumn?: string;
}

export class CreateTableDto implements CreateTableDefinition {
  @IsString()
  @MinLength(1)
  name: string;

  @IsArray()
  @ValidateNested({ each: true })
  columns: CreateColumnDto[];
}
