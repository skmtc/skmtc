import { RsList } from '@/src/RsList.ts'

/**
 * The `derive` attribute of a declaration, on a line of its own:
 * `#[derive(Debug, Clone, PartialEq)]`. Each name is a trait that the
 * compiler implements for the type.
 *
 * It does not import a trait. A producer that derives a trait of a crate
 * (`Serialize`) registers the import.
 */
export class RsDerive {
  traits: RsList<string>

  constructor(traits: string[]) {
    this.traits = RsList.toArguments(traits)
  }

  toString(): string {
    return `#[derive(${this.traits})]\n`
  }
}
