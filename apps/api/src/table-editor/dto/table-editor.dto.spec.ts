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

  describe('foreign key pair validation', () => {
    const makeBody = (foreignKey: Record<string, unknown>) => ({
      name: 'example',
      columns: [
        {
          name: 'user_id',
          type: 'bigint',
          isNullable: false,
          isPrimaryKey: false,
          ...foreignKey,
        },
      ],
    });

    const validate = (foreignKey: Record<string, unknown>) =>
      pipe.transform(makeBody(foreignKey), {
        type: 'body',
        metatype: CreateTableDto,
      });

    it('accepts when both foreign key fields are omitted', async () => {
      await expect(validate({})).resolves.toBeInstanceOf(CreateTableDto);
    });

    it('accepts when both foreign key fields are empty strings', async () => {
      await expect(
        validate({ foreignKeyTable: '', foreignKeyColumn: '' }),
      ).resolves.toBeInstanceOf(CreateTableDto);
    });

    it('accepts when both foreign key fields have values', async () => {
      await expect(
        validate({ foreignKeyTable: 'users', foreignKeyColumn: 'id' }),
      ).resolves.toBeInstanceOf(CreateTableDto);
    });

    it('rejects when only foreignKeyTable has a value', async () => {
      await expect(
        validate({ foreignKeyTable: 'users', foreignKeyColumn: '' }),
      ).rejects.toThrow();
      await expect(validate({ foreignKeyTable: 'users' })).rejects.toThrow();
    });

    it('rejects when only foreignKeyColumn has a value', async () => {
      await expect(
        validate({ foreignKeyTable: '', foreignKeyColumn: 'id' }),
      ).rejects.toThrow();
      await expect(validate({ foreignKeyColumn: 'id' })).rejects.toThrow();
    });
  });
});
