import type { Stringable } from '@skmtc/core/Stringable'
import { RsBlock } from '@/src/RsBlock.ts'
import type { RsListItem } from '@/src/RsList.ts'

/** Constructor arguments for {@link RsImpl}. */
export type RsImplArgs = {
  /** The type that the functions are members of. */
  name: string
  /** The functions of the block: the `definitions` of an Index. */
  items: RsListItem<Stringable>[]
}

/**
 * The functions of a type, in the block where Rust declares them:
 *
 * ```rust
 * impl PetsApi {
 *     pub async fn list_pets(&self) -> … { … }
 *
 *     pub async fn create_pet(&self, body: NewPet) -> … { … }
 * }
 * ```
 *
 * It reads `items` when it renders, so give it the array of an Index
 * itself: the functions arrive after the constructor.
 */
export class RsImpl {
  name: string
  body: RsBlock

  constructor({ name, items }: RsImplArgs) {
    this.name = name
    this.body = new RsBlock(items, { separator: '\n\n' })
  }

  toString(): string {
    return `impl ${this.name} ${this.body}`
  }
}
