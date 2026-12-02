import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock, type JavaBlockItem } from '@/src/JavaBlock.ts'
import { JavaClause } from '@/src/JavaClause.ts'
import type { JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaSealedInterface}. */
export type JavaSealedInterfaceArgs = {
  /** The name of the interface: the name of its identifier. */
  name: string
  /** The doc comment above the interface: a `JavaDoc`. */
  javadoc?: Stringable
  annotations?: JavaListItem<Stringable>[]
  /** Each type that implements the interface. A sealed interface has one or more. */
  permits: JavaListItem<Stringable>[]
  /** What the interface declares: a nested type, the nested types of its file. */
  members?: JavaBlockItem[]
}

/**
 * The declaration of a sealed interface: a type that is one of the types
 * it names, and no other.
 *
 * ```java
 * /**
 *  * A pet.
 *  *\/
 * public sealed interface Pet permits Cat, Dog {}
 * ```
 *
 * A `switch` over a sealed interface is complete when it has a case for
 * each permitted type. Each permitted type is in the package of the
 * interface, and says `implements` with the name of the interface. It
 * reads its permitted types and its members when it renders.
 */
export class JavaSealedInterface {
  name: string
  javadoc: Stringable
  annotations: JavaAnnotations
  permits: JavaClause
  body: JavaBlock

  constructor({ name, javadoc = '', annotations = [], permits, members = [] }: JavaSealedInterfaceArgs) {
    this.name = name
    this.javadoc = javadoc
    this.annotations = JavaAnnotations.toLines(annotations)
    this.permits = new JavaClause({ keyword: 'permits', types: permits })
    this.body = new JavaBlock(members)
  }

  toString(): string {
    return `${this.javadoc}${this.annotations}public sealed interface ${this.name}${this.permits} ${this.body}`
  }
}
