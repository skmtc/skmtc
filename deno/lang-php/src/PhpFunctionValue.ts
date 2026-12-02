import type { Stringable } from '@skmtc/core/Stringable'
import { PhpBlock } from '@/src/PhpBlock.ts'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'

/** Constructor arguments for {@link PhpFunctionValue}. */
export type PhpFunctionValueArgs = {
  /** The parameters, on one line. `undefined` and `null` are absent parameters. */
  parameters: PhpListItem<Stringable>[]
  returnType: Stringable
  statements: PhpListItem<Stringable>[]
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
  parameters: PhpList
  returnType: Stringable
  body: PhpBlock

  constructor({ parameters, returnType, statements }: PhpFunctionValueArgs) {
    this.parameters = PhpList.toArguments(parameters)
    this.returnType = returnType
    this.body = new PhpBlock(statements)
  }

  toString(): string {
    return `(${this.parameters}): ${this.returnType}
${this.body}`
  }
}
