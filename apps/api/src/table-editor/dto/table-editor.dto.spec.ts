import { ValidationPipe } from '@nestjs/common';
import { CreateTableDto } from './table-editor.dto.js';

describe('CreateTableDto validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  it('accepts the default columns payload from the create-table drawer', async () => {
    const body = {
      name: 'example',
      columns: [
        {
          name: 'id',
          type: 'bigint',
          isNullable: false,
          isPrimaryKey: true,
          defaultValue: '',
        },
        {
          name: 'created_at',
          type: 'timestamp',
          isNullable: false,
          isPrimaryKey: false,
          defaultValue: 'now()',
        },
      ],
    };

    const result = await pipe.transform(body, {
      type: 'body',
      metatype: CreateTableDto,
    });

    expect(result).toBeInstanceOf(CreateTableDto);
    expect(result.columns).toHaveLength(2);
    expect(result.columns[0]).toBeInstanceOf(Object);
    expect(result.columns[0]).toMatchObject({
      name: 'id',
      type: 'bigint',
      isNullable: false,
      isPrimaryKey: true,
    });
  });

  it('rejects unknown properties inside a column', async () => {
    await expect(
      pipe.transform(
        {
          name: 'example',
          columns: [
            {
              name: 'id',
              type: 'bigint',
              isNullable: false,
              isPrimaryKey: true,
              unknownField: 'x',
            },
          ],
        },
        { type: 'body', metatype: CreateTableDto },
      ),
    ).rejects.toThrow();
  });
});
