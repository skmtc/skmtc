import type { GenerateContextType } from '@skmtc/core/generate'
import { JavaSnippet } from '@/src/JavaSnippet.ts'

/** Arguments for {@link JavaTypeName}. */
export type JavaTypeNameArgs = {
  context: GenerateContextType
  /** The file that writes the name. */
  destinationPath: string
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
 * reads and no other.
 */
export class JavaTypeName extends JavaSnippet {
  name: string

  constructor({ context, destinationPath, qualifiedName }: JavaTypeNameArgs) {
    super({ context })

    this.name = qualifiedName.split('.').at(-1) ?? qualifiedName

    this.register({ imports: [qualifiedName], destinationPath })
  }

  override toString(): string {
    return this.name
  }
}
