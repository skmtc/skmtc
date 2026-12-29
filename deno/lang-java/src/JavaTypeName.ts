import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** Arguments for {@link JavaTypeName}. */
export type JavaTypeNameArgs = {
  context: GenerateContextType
  /** The file that writes the name. */
  destinationPath: WorkspacePath
  /** The full name of the type: `java.util.List`. */
  qualifiedName: string
}

/**
 * A type of a library, where code writes it: the simple name, with its
 * import in the file.
 *
 * ```ts
 * new JavaTypeName({ context, destinationPath, qualifiedName: 'java.util.List' })
 * ```
 *
 * renders `List`, and the file gets `import java.util.List;`. The
 * producer that writes the name makes it, so a file imports each type it
 * reads and no other. A type of `java.lang` (`java.lang.String`) gets no
 * import line.
 */
export class JavaTypeName extends JavaSnippet {
  name: string

  constructor({ context, destinationPath, qualifiedName }: JavaTypeNameArgs) {
    super({ context })

    this.name = qualifiedName.slice(qualifiedName.lastIndexOf('.') + 1)

    this.register({ imports: [qualifiedName], destinationPath })
  }

  override toString(): string {
    return this.name
  }
}

/** Arguments for {@link JavaMember}. */
export type JavaMemberArgs = {
  /** The type that holds the member: a string, or a {@link JavaTypeName}. */
  owner: Stringable
  /** The name of the member below the type: `Include.NON_NULL`. */
  name: string
}

/** A member of a type, where code reads it: `JsonInclude.Include.NON_NULL`. */
export class JavaMember {
  owner: Stringable
  name: string

  constructor({ owner, name }: JavaMemberArgs) {
    this.owner = owner
    this.name = name
  }

  toString(): string {
    return `${this.owner}.${this.name}`
  }
}
