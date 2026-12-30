import type { Stringable } from '@skmtc/core'

/** Constructor arguments for {@link TsTypeAnnotation}. */
export type TsTypeAnnotationArgs = {
  /** The type. */
  type: Stringable
}

/**
 * The type after a name or a parameter list, with its colon: `: Promise<Pet>`.
 *
 * A name that can have no type holds a `Maybe` of this class, so the colon
 * goes away with the type.
 */
export class TsTypeAnnotation {
  type: Stringable

  constructor({ type }: TsTypeAnnotationArgs) {
    this.type = type
  }

  toString(): string {
    return `: ${this.type}`
  }
}
