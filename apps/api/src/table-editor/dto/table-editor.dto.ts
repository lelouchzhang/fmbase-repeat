import { DATA_TYPE } from '@fmbase/constants';
import type {
  CreateTableInput,
  DataType,
  NewColumnInput,
} from '@fmbase/types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { IsPairedWith } from '../../common/decorators/is-paired-with.decorator.js';

export class CreateColumnDto implements NewColumnInput {
  @IsString()
  @MinLength(1)
  name: string;

  @IsIn(DATA_TYPE)
  type: DataType;

  @IsBoolean()
  isNullable: boolean;

  @IsBoolean()
  isPrimaryKey: boolean;

  @IsOptional()
  @IsString()
  defaultValue?: string;

  @IsPairedWith('foreignKeyColumn')
  foreignKeyTable?: string;

  @IsPairedWith('foreignKeyTable')
  foreignKeyColumn?: string;
}

export class CreateTableDto implements CreateTableInput {
  @IsString()
  @MinLength(1)
  name: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateColumnDto)
  columns: CreateColumnDto[];
}
