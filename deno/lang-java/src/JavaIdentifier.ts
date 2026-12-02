import { IdentifierBase } from '@skmtc/core/dsl'
import type { IdentifierType } from '@skmtc/core/dsl'
import type { IdentifierBaseArgs } from '@skmtc/core'
import type { JavaEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Java projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link JavaEntityType}.
 */
export type JavaIdentifierType = IdentifierType & { type: JavaEntityType }

/** Constructor arguments for {@link JavaIdentifier}. */
export type JavaIdentifierArgs = IdentifierBaseArgs & {
  type: JavaEntityType
}

/**
 * Java's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head | The value starts with |
 * |---|---|---|
 * | `record` | `public record Order` | `(`, the components |
 * | `enum` | `public enum OrderStatus ` | `{` |
 * | `class` | `public class Client ` | `{` |
 * | `interface` | `public interface PetsService ` | `{` |
 *
 * {@link import('@/src/JavaDefinition.ts').JavaDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 *
 * An identifier that is not `exported` has no `public`: the type is then
 * for its own package only, and its file can have any name.
 */
export class JavaIdentifier extends IdentifierBase {
  type: JavaEntityType

  constructor({ name, typeName, exported, type }: JavaIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
  }

  override toString(): string {
    const visibility = this.exported ? 'public ' : ''

    return this.type === 'record'
      ? `${visibility}record ${this.name}`
      : `${visibility}${this.type} ${this.name} `
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link JavaIdentifier}. */
export const isJavaIdentifier = (identifier: IdentifierBase): identifier is JavaIdentifier =>
  identifier instanceof JavaIdentifier
