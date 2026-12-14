import { DATA_TYPE } from '@fmbase/constants';
import type { AddColumnInput, DataType } from '@fmbase/types';
import { IsIn, IsString } from 'class-validator';

export class AddColumnDto implements AddColumnInput {
  @IsString()
  name: string;

  @IsIn(DATA_TYPE)
  type: DataType;

  @IsString()
  defaultValue?: string;
}
