import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  registerDecorator,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidationOptions,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { parseAmountMinor } from '../domain/minor-units.js';

/**
 * `@IsAmountMinor()`: accept a minor-unit amount as a decimal string or as a
 * JSON number, and hand the service a `bigint`.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHY ONE DECORATOR AND NOT A STACK OF BUILT-IN ONES
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The replaced version was `@IsInt() @IsPositive() @Max(MAX_SAFE_INTEGER)`,
 * and it had two problems that no combination of built-in validators fixes.
 *
 * It refused the string form, which is the form every response from this API
 * contains, so a client could not send back what it had just been given. And
 * when it refused anything at all it refused it three times over: a string
 * amount produced "must not be greater than 9007199254740991", "must be
 * greater than zero" and "must be an integer", of which none was the reason
 * and two were false. Built-in validators each see the raw value and each
 * answer independently, so a value of the wrong TYPE fails all of them.
 *
 * One constraint classifies the input once and returns one sentence naming the
 * actual mistake. See parseAmountMinor for the classification.
 *
 * ── WHY THE TRANSFORM AND THE VALIDATOR SHIP TOGETHER ─────────────────────
 * They are two halves of one decision and neither is correct alone. Without
 * the transform the service receives a string; without the validator the
 * transform has to either throw (a 500 from inside the ValidationPipe, for
 * what is plainly a 400) or pass bad input through silently. Composing them
 * into a single decorator means a DTO cannot apply one and forget the other.
 */
export function IsAmountMinor(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(ParseAmountMinor(), ValidateAmountMinor(options));
}

/**
 * The parsing half.
 *
 * class-transformer runs this before validation, so the validator below sees a
 * `bigint` when the input was good and the UNTOUCHED original when it was not.
 * That is deliberate: the validator's message has to describe what the caller
 * actually sent, and it cannot do that if the transform has already replaced
 * the value with a sentinel or thrown it away.
 */
function ParseAmountMinor(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => {
    const parsed = parseAmountMinor(value);
    return parsed.ok ? parsed.value : value;
  });
}

@ValidatorConstraint({ name: 'isAmountMinor', async: false })
class IsAmountMinorConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return parseAmountMinor(value).ok;
  }

  defaultMessage(args: ValidationArguments): string {
    const parsed = parseAmountMinor(args.value);
    /* class-validator only calls this after `validate` returned false, so the
       `ok` branch is unreachable. It is written as a narrowing rather than a
       cast so that the compiler, and not a comment, is what guarantees
       `reason` exists. */
    return parsed.ok
      ? 'amountMinor is not a valid amount in minor units'
      : parsed.reason;
  }
}

function ValidateAmountMinor(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    registerDecorator({
      name: 'isAmountMinor',
      target: target.constructor,
      propertyName: propertyName.toString(),
      options,
      validator: IsAmountMinorConstraint,
    });
  };
}
