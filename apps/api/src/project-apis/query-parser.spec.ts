import { BadRequestException } from '@nestjs/common';
import { parseQueryParams } from './query-parser.js';

describe('parseQueryParams filter operand boundary', () => {
  it('accepts an empty operand for eq to query empty strings', () => {
    const { filters } = parseQueryParams({ name: 'eq.' });

    expect(filters).toEqual([{ column: 'name', operator: '=', value: '' }]);
  });

  it('accepts an empty operand for other comparison operators', () => {
    const { filters } = parseQueryParams({
      name: 'neq.',
      note: 'like.',
      email: 'ilike.',
    });

    expect(filters).toEqual([
      { column: 'name', operator: '!=', value: '' },
      { column: 'note', operator: 'LIKE', value: '' },
      { column: 'email', operator: 'ILIKE', value: '' },
    ]);
  });

  it('still rejects a filter without an operator', () => {
    expect(() => parseQueryParams({ name: 'abc' })).toThrow(BadRequestException);
    expect(() => parseQueryParams({ name: '.abc' })).toThrow(
      BadRequestException,
    );
  });

  it('still rejects unsupported operators', () => {
    expect(() => parseQueryParams({ name: 'foo.bar' })).toThrow(
      BadRequestException,
    );
  });

  it('still validates is values, including an empty one', () => {
    expect(() => parseQueryParams({ name: 'is.' })).toThrow(BadRequestException);
    expect(() => parseQueryParams({ name: 'is.bogus' })).toThrow(
      BadRequestException,
    );

    expect(parseQueryParams({ name: 'is.null' }).filters).toEqual([
      { column: 'name', operator: 'IS', value: 'null' },
    ]);
  });
});
