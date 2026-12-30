import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsAttributes, type CsAttribute } from '@/src/CsAttribute.ts'
import { CsBlock } from '@/src/CsBlock.ts'

/**
 * The body of an enum: what follows the name in `public enum PetStatus`.
 *
 * ```csharp
 * {
 *     [JsonStringEnumMemberName("available")]
 *     Available,
 *
 *     [JsonStringEnumMemberName("sold")]
 *     Sold
 * }
 * ```
 */
export class CsEnum {
  body: CsBlock

  constructor(members: (Stringable | Maybe<Stringable>)[]) {
    this.body = new CsBlock(members, { separator: ',\n\n' })
  }

  toString(): string {
    return `
${this.body}`
  }
}

/** Constructor arguments for {@link CsEnumMember}. */
export type CsEnumMemberArgs = {
  /** The C# name, in Pascal case. */
  name: string
  attributes?: (CsAttribute | Maybe<CsAttribute>)[]
}

/**
 * One member of a {@link CsEnum}, with its attributes above it:
 *
 * ```csharp
 * [JsonStringEnumMemberName("sold")]
 * Sold
 * ```
 */
export class CsEnumMember {
  name: string
  attributes: CsAttributes

  constructor({ name, attributes = [] }: CsEnumMemberArgs) {
    this.name = name
    this.attributes = new CsAttributes(attributes)
  }

  toString(): string {
    return `${this.attributes}${this.name}`
  }
}
