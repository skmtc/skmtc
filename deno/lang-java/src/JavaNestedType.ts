import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { createNestedType } from '@/src/createIdentifier.ts'
import { JavaSnippet } from '@/src/JavaSnippet.ts'

/** Arguments for {@link JavaNestedType}. */
export type JavaNestedTypeArgs = {
  context: GenerateContextType
  /** The file whose type declares the nested type. */
  destinationPath: string
  /** The declaration: a `JavaRecord` or a `JavaEnum`, with its name. */
  declaration: GeneratedValue & { name: string }
}

/**
 * A type that has no file of its own, where code writes it: its name.
 * The declaration goes into the body of the type of the file.
 *
 * ```java
 * public record Order(
 *   @JsonProperty("shipTo") OrderShipTo shipTo        the name
 * ) {
 *   public record OrderShipTo(                        the declaration
 *     @JsonProperty("city") String city
 *   ) {}
 * }
 * ```
 *
 * Java has no type that is written in place of a name: an inline object
 * is a record with a name, and an inline enum is an enum with a name.
 * The type of the file renders its nested types: give it `toNestedTypes`
 * of `register.ts`.
 *
 * Each nested type of one file needs a name of its own: take it with
 * `claimNestedName` of `register.ts` before you make the declaration. A
 * second declaration of one name in a file throws.
 */
export class JavaNestedType extends JavaSnippet {
  name: string

  constructor({ context, destinationPath, declaration }: JavaNestedTypeArgs) {
    super({ context })

    this.name = declaration.name

    this.defineAndRegister({
      identifier: createNestedType(declaration.name),
      value: declaration,
      destinationPath
    })
  }

  override toString(): string {
    return this.name
  }
}
