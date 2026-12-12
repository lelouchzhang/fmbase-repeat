import { DATA_TYPE } from '@fmbase/constants';
import type { DataTypes } from '@fmbase/types';
import { IsIn, IsString } from 'class-validator';

export class AddColumnDto {
  @IsString()
  name: string;

  @IsIn(DATA_TYPE)
  type: DataTypes;

  @IsString()
  defaultValue?: string;
}
