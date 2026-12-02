import { toStringLiteral } from '@/src/toStringLiteral.ts'

/**
 * A string of the document where code reads it: `'application/json'`. It
 * keeps the text, and writes the literal when it renders
 * ({@link toStringLiteral}).
 */
export class PhpString {
  value: string

  constructor(value: string) {
    this.value = value
  }

  toString(): string {
    return toStringLiteral(this.value)
  }
}
