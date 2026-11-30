import { DefinitionBase } from '@skmtc/core'
import type { GeneratedValue, GenerateContextType } from '@skmtc/core'
import type { PyIdentifier } from '@/src/PyIdentifier.ts'
import type { PyEntityType } from '@/src/createIdentifier.ts'
import { PyDecorators } from '@/src/PyDecorators.ts'

/** Constructor arguments for {@link PyDefinition}. */
export type PyDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: PyIdentifier
  value: Value
}

/**
 * What stands between the head of a declaration and its value. An
 * assignment (`type Name = …`, `name = …`) has ` = `. A `class` or a `def`
 * has nothing: its value renders all that follows the name, from the
 * opening parenthesis to the end of the body.
 */
const pyValueSeparators = {
  'class': '',
  'type-alias': ' = ',
  'variable': ' = ',
  'def': '',
  'async-def': ''
} as const satisfies Record<PyEntityType, string>

/**
 * Python's definition: the head that the identifier renders, then the
 * value.
 *
 * ```python
 * type PetStatus = Literal["available", "sold"]     # head = value
 * class Pet(BaseModel):                             # head, then the value:
 *     id: int                                       # (bases), ':' and body
 * ```
 *
 * The value of a `class` is a {@link import('@/src/PyClassValue.ts').PyClassValue}
 * and the value of a `def` is a
 * {@link import('@/src/PyFunctionValue.ts').PyFunctionValue}, or a projection
 * that renders one.
 *
 * A Python docstring is the first statement of a body, so a description is
 * a part of the value and not of the definition.
 *
 * Decorators render above the head. The neutral `Lang.toDefinition` has no
 * place for them, so the value carries them: see
 * {@link import('@/src/PyDecorators.ts').PyDecorated}.
 */
export class PyDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: PyIdentifier
  decorators: PyDecorators

  constructor({ context, identifier, value }: PyDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.decorators = new PyDecorators(value)
  }

  override toString(): string {
    return `${this.decorators}${this.identifier}${pyValueSeparators[this.identifier.type]}${this.value}`
  }
}
