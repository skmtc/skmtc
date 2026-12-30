import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock, type JavaBlockItem } from '@/src/JavaBlock.ts'

/** Arguments for {@link JavaClass}. */
export type JavaClassArgs = {
  /** The name of the class: the name of its identifier. */
  name: string
  /** The doc comment above the class: a `JavaDoc`. */
  javadoc: Maybe<Stringable>
  annotations?: (Stringable | Maybe<Stringable>)[]
  /**
   * What the class declares, in order: fields, a constructor, methods.
   * An item is one member, or a `List` of members, and never an array.
   * The methods of an Index arrive after the class is made, so they are a
   * `List` on its array: `new List(this.definitions, '\n\n')`.
   */
  members: JavaBlockItem[]
}

/**
 * The declaration of a class that no class extends.
 *
 * ```java
 * /**
 *  * Everything about your pets.
 *  *\/
 * public final class PetsService {
 *   private final ApiClient client;
 *
 *   public PetsService(ApiClient client) {
 *     this.client = client;
 *   }
 *
 *   public Pet getApiPetsPetId(Long petId) { … }
 * }
 * ```
 *
 * It reads its members when it renders.
 */
export class JavaClass {
  name: string
  javadoc: Maybe<Stringable>
  annotations: JavaAnnotations
  body: JavaBlock

  constructor({ name, javadoc, annotations = [], members }: JavaClassArgs) {
    this.name = name
    this.javadoc = javadoc
    this.annotations = JavaAnnotations.toLines(annotations)
    this.body = new JavaBlock(members)
  }

  toString(): string {
    return `${this.javadoc}${this.annotations}public final class ${this.name} ${this.body}`
  }
}
