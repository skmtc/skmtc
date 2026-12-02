import type { Stringable } from "@skmtc/core/Stringable";
import { GoBlock } from "@/src/GoBlock.ts";
import { GoList, type GoListItem } from "@/src/GoList.ts";

/** Constructor arguments for {@link GoFunctionValue}. */
export type GoFunctionValueArgs = {
  parameters: GoListItem<Stringable>[];
  results: GoListItem<Stringable>[];
  statements: GoListItem<Stringable>[];
};

/**
 * What a function or a method renders after its name: the parameters, the
 * results and the body.
 *
 * ```go
 * (ctx context.Context, petID int64) (*Pet, *Response, error) {
 * 	…
 * }
 * ```
 *
 * It is the value of a `func` or a `method` definition, whose identifier
 * renders `func Name` or `func (s *PetsService) Name`.
 */
export class GoFunctionValue {
  parameters: GoList;
  results: GoResults;
  body: GoBlock;

  constructor({ parameters, results, statements }: GoFunctionValueArgs) {
    this.parameters = GoList.toArguments(parameters);
    this.results = new GoResults(results);
    this.body = new GoBlock(statements);
  }

  toString(): string {
    return `(${this.parameters})${this.results} ${this.body}`;
  }
}

/**
 * The results of a function, with the space before them: nothing, ` error`
 * or ` (*Pet, *Response, error)`. Go writes one result with no parentheses.
 */
export class GoResults {
  types: GoList;

  constructor(types: GoListItem<Stringable>[]) {
    this.types = GoList.toArguments(types);
  }

  toString(): string {
    if (this.types.values.length === 0) {
      return "";
    }

    return this.types.values.length === 1
      ? ` ${this.types}`
      : ` (${this.types})`;
  }
}

/** Constructor arguments for {@link GoParameter}. */
export type GoParameterArgs = {
  name: string;
  type: Stringable;
};

/** One parameter of a function: `petID int64`. */
export class GoParameter {
  name: string;
  type: Stringable;

  constructor({ name, type }: GoParameterArgs) {
    this.name = name;
    this.type = type;
  }

  toString(): string {
    return `${this.name} ${this.type}`;
  }
}
