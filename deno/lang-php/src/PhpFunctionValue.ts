import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpBlock } from '@/src/PhpBlock.ts'

/** Constructor arguments for {@link PhpFunctionValue}. */
export type PhpFunctionValueArgs = {
  /** The parameters, on one line. A `Nothing` is an absent parameter. */
  parameters: (Stringable | Maybe<Stringable>)[]
  returnType: Stringable
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a method renders after its name: its parameters, its return type
 * and its body.
 *
 * ```php
 * (int $petId): Pet
 * {
 *     return Pet::fromArray($data);
 * }
 * ```
 *
 * It is the value of a `method` definition, whose identifier renders
 * `public function getPet`. {@link import('@/src/PhpMethod.ts').PhpMethod}
 * holds one too.
 */
export class PhpFunctionValue {
  parameters: List
  returnType: Stringable
  body: PhpBlock

  constructor({ parameters, returnType, statements }: PhpFunctionValueArgs) {
    this.parameters = new List(parameters)
    this.returnType = returnType
    this.body = new PhpBlock(statements)
  }

  toString(): string {
    return `(${this.parameters}): ${this.returnType}
${this.body}`
  }
}
