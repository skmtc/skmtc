import type { Stringable } from '@skmtc/core/Stringable'
import { RsList, type RsListItem } from '@/src/RsList.ts'

/** Constructor arguments for {@link RsTraitImpl}. */
export type RsTraitImplArgs = {
  /** The lifetimes and types that the block declares: `'de`. With none, the block has no list. */
  generics?: string[]
  /** The trait, as the block names it: `Deserialize<'de>`, `std::fmt::Display`. */
  trait: string
  /** The items of the block: its functions. */
  body: Stringable
}

/**
 * A trait that a declaration implements by hand, without the type: the
 * definition adds the name of the type when it renders.
 *
 * A value with an `implementations` field gives them to its definition
 * ({@link import('@/src/RsDefinition.ts').RsImplemented}), and each one
 * is a block after the declaration:
 *
 * ```rust
 * impl<'de> Deserialize<'de> for Pet {
 *     …
 * }
 * ```
 */
export class RsTraitImpl {
  generics: RsGenericParameters
  trait: string
  body: Stringable

  constructor({ generics = [], trait, body }: RsTraitImplArgs) {
    this.generics = new RsGenericParameters(generics)
    this.trait = trait
    this.body = body
  }

  /** The head of the block up to the type, which the definition writes. */
  toString(): string {
    return `impl${this.generics} ${this.trait}`
  }
}

/** The parameters that a block or a function declares: `<'de>`, or nothing with none. */
export class RsGenericParameters {
  names: RsList<string>

  constructor(names: string[]) {
    this.names = RsList.toArguments(names)
  }

  toString(): string {
    return this.names.values.length === 0 ? '' : `<${this.names}>`
  }
}

/** Constructor arguments for {@link RsImplementations}. */
export type RsImplementationsArgs = {
  /** The name of the type that implements the traits. */
  name: string
  implementations: RsListItem<RsTraitImpl>[]
}

/** The blocks after a declaration that implement traits for it, each after a blank line. */
export class RsImplementations {
  blocks: RsList<RsImplementation>

  constructor({ name, implementations }: RsImplementationsArgs) {
    this.blocks = RsList.toSequence(
      implementations.map(implementation =>
        implementation ? new RsImplementation({ name, implementation }) : undefined
      )
    )
  }

  toString(): string {
    return `${this.blocks}`
  }
}

type RsImplementationArgs = {
  name: string
  implementation: RsTraitImpl
}

/** One block that implements a trait for a type, after a blank line. */
class RsImplementation {
  name: string
  implementation: RsTraitImpl

  constructor({ name, implementation }: RsImplementationArgs) {
    this.name = name
    this.implementation = implementation
  }

  toString(): string {
    return `

${this.implementation} for ${this.name} ${this.implementation.body}`
  }
}
