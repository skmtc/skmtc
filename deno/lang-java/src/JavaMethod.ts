import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock, type JavaBlockItem } from '@/src/JavaBlock.ts'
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
  /** The name of the method: the name of its identifier. */
  name: string
  /** The doc comment above the method: a `JavaDoc`. */
  javadoc?: Stringable
  annotations?: JavaListItem<Stringable>[]
  /** The type that the method returns. With none, the method is `void`. */
  returnType?: Stringable
  parameters?: JavaListItem<Stringable>[]
  statements: JavaBlockItem[]
}

/** The return type of a method that returns nothing. */
export const VOID = 'void'

/**
 * A public method of a class.
 *
 * ```java
 * /**
 *  * Find a pet by its id.
 *  *\/
 * public Pet getApiPetsPetId(Long petId) {
 *   ApiRequest request = new ApiRequest("GET", "/pets/{petId}");
 *
 *   return client.send(request, new TypeReference<Pet>() {});
 * }
 * ```
 */
export class JavaMethod {
  name: string
  javadoc: Stringable
  annotations: JavaAnnotations
  returnType: Stringable
  parameters: JavaList
  body: JavaBlock

  constructor({
    name,
    javadoc = '',
    annotations = [],
    returnType = VOID,
    parameters = [],
    statements
  }: JavaMethodArgs) {
    this.name = name
    this.javadoc = javadoc
    this.annotations = JavaAnnotations.toLines(annotations)
    this.returnType = returnType
    this.parameters = JavaList.toArguments(parameters)
    this.body = new JavaBlock(statements)
  }

  toString(): string {
    return `${this.javadoc}${this.annotations}public ${this.returnType} ${this.name}(${this.parameters}) ${this.body}`
  }
}
