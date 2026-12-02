import { IdentifierBase } from '@skmtc/core/dsl'
import type { IdentifierType, Stringable } from '@skmtc/core/dsl'
import type { IdentifierBaseArgs } from '@skmtc/core'
import type { JavaEntityType } from '@/src/createIdentifier.ts'
import { VOID } from '@/src/JavaMethod.ts'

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
 * | `method` | `public Pet getPet` | `(`, the parameters |
 *
 * Java writes the return type of a method before its name. A method
 * identifier renders `typeName` there, or `void` with none. A definition
 * whose value holds the return type renders the head with that type:
 * see {@link JavaMethodHead}.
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

    switch (this.type) {
      case 'record':
        return `${visibility}record ${this.name}`
      case 'method':
        return `${new JavaMethodHead({ identifier: this, returnType: this.typeName ?? VOID })}`
      default:
        return `${visibility}${this.type} ${this.name} `
    }
  }
}

/** Arguments for {@link JavaMethodHead}. */
export type JavaMethodHeadArgs = {
  identifier: JavaIdentifier
  returnType: Stringable
}

/**
 * The head of a method, up to its parameters: `public Pet getPet`.
 *
 * The return type is a producer, such as the type of a model with its
 * import, so it stays a producer until the file is written.
 */
export class JavaMethodHead {
  identifier: JavaIdentifier
  returnType: Stringable

  constructor({ identifier, returnType }: JavaMethodHeadArgs) {
    this.identifier = identifier
    this.returnType = returnType
  }

  toString(): string {
    const visibility = this.identifier.exported ? 'public ' : ''

    return `${visibility}${this.returnType} ${this.identifier.name}`
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link JavaIdentifier}. */
export const isJavaIdentifier = (identifier: IdentifierBase): identifier is JavaIdentifier =>
  identifier instanceof JavaIdentifier
