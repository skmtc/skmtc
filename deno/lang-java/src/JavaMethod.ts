import type { Stringable } from '@skmtc/core/dsl'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaParameter}. */
export type JavaParameterArgs = {
  /** The Java name: from `JavaName.toMemberName()`, and unique in its method. */
  name: string
  type: Stringable
}

/** One parameter of a method or a constructor: `Long petId`. */
export class JavaParameter {
  name: string
  type: Stringable

  constructor({ name, type }: JavaParameterArgs) {
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.type} ${this.name}`
  }
}

/** Arguments for {@link JavaMethod}. */
export type JavaMethodArgs = {
  /** The type that the method returns. With none, the method is `void`. */
  returnType?: Stringable
  parameters: JavaListItem<Stringable>[]
  statements: JavaListItem<Stringable>[]
}

/** The return type of a method that returns nothing. */
export const VOID = 'void'

/**
 * A method, as it is written after its name: the parameters and the
 * body.
 *
 * ```java
 * (Long petId) {
 *   ApiRequest request = new ApiRequest("GET", "/pets/{petId}");
 *
 *   return client.send(request, new TypeReference<Pet>() {});
 * }
 * ```
 *
 * Java writes the return type before the name, where the value cannot
 * render it. The method holds it in `returnType`, and its definition
 * writes it in the head
 * ({@link import('@/src/JavaDefinition.ts').JavaTyped}).
 */
export class JavaMethod {
  returnType: Stringable
  parameters: JavaList
  body: JavaBlock

  constructor({ returnType = VOID, parameters, statements }: JavaMethodArgs) {
    this.returnType = returnType
    this.parameters = JavaList.toArguments(parameters)
    this.body = new JavaBlock(statements)
  }

  toString(): string {
    return `(${this.parameters}) ${this.body}`
  }
}
