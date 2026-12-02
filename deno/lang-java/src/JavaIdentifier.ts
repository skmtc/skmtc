import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierBaseArgs } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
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
 * Java's identifier: a name, and where its declaration goes.
 *
 * | Kind | Where |
 * |---|---|
 * | `type` | At the top of a file of its name: `Order` in `Order.java` |
 * | `nestedType` | Inside the type of its file: `Order.ShipTo` |
 * | `method` | Inside the class that is its Index |
 *
 * It renders its name. The value of the definition renders the
 * declaration: Java writes a doc comment, annotations and a return type
 * before the name, and only the value has them.
 */
export class JavaIdentifier extends IdentifierBase {
  type: JavaEntityType

  constructor({ name, typeName, exported, type }: JavaIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link JavaIdentifier}. */
export const isJavaIdentifier = (identifier: IdentifierBase): identifier is JavaIdentifier =>
  identifier instanceof JavaIdentifier
