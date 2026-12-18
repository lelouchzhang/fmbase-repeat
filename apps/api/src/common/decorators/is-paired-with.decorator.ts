import type { ValidationArguments, ValidationOptions } from 'class-validator';
import { registerDecorator } from 'class-validator';

/**
 * @description 把空字符串（含纯空白）、null、undefined 统一视为“未提供”，
 * 避免调用方传 "" 与省略字段得到不同的校验结果
 */
const isBlank = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '');

/**
 * @description 校验两个字段必须同时提供或同时省略（可选字段互为一组）；
 * 字段存在时要求是字符串，省略/空值等价。
 * 注意：不能与 `@IsOptional()` 叠用——`@IsOptional()` 在字段为 undefined 时会跳过该字段上的所有校验器，
 * 导致“本字段省略、对端有值”的非法请求漏过校验。
 * @example
 *   @IsPairedWith('foreignKeyColumn')
 *   foreignKeyTable?: string;
 */
export function IsPairedWith(
  pairedProperty: string,
  validationOptions?: ValidationOptions,
) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPairedWith',
      target: object.constructor,
      propertyName,
      constraints: [pairedProperty],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          if (!isBlank(value) && typeof value !== 'string') {
            return false;
          }
          const pairedValue = (args.object as Record<string, unknown>)[
            pairedProperty
          ];
          return isBlank(value) === isBlank(pairedValue);
        },
        defaultMessage(args: ValidationArguments) {
          const field = args.property;
          return `${field} 与 ${pairedProperty} 必须同时提供或同时省略`;
        },
      },
    });
  };
}
