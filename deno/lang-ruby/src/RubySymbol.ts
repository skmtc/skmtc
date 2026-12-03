/**
 * A symbol: `:name`. The name is one that Ruby reads as a name of a
 * method, a variable or a constant, such as each form of
 * {@link import('@/src/RubyName.ts').RubyName} gives. A symbol of any
 * other text needs quotes, which this class does not write.
 */
export class RubySymbol {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `:${this.name}`
  }
}
