import { type GenerateContextType, type Maybe, Nothing, nothing, SnippetBase } from '@skmtc/core'

type ZodConstraintArgs = {
  context: GenerateContextType;
  name: string;
  value: number;
};

type ZodConstraintFromArgs = {
  context: GenerateContextType;
  name: string;
  /** The schema's limit: `nothing` when the schema sets none. `0` is a limit. */
  value: Maybe<number>;
};

/** `.min(3)`: one limit on a zod schema. */
export class ZodConstraint extends SnippetBase {
  name: string;
  value: number;
  constructor({ context, name, value }: ZodConstraintArgs) {
    super({ context });

    this.name = name;
    this.value = value;
  }

  /** `nothing` when the schema sets no limit. */
  static from({ context, name, value }: ZodConstraintFromArgs): ZodConstraint | Nothing {
    return Nothing.is(value) ? nothing : new ZodConstraint({ context, name, value });
  }

  override toString(): string {
    return `.${this.name}(${this.value})`;
  }
}
