import { ImportBase } from '@skmtc/core/ImportBase'

/**
 * A reference to a definition in another file.
 *
 * Blood has no imports: a file reads each name of its own namespace, and
 * the name of another package by its path (`std.json.Value`). The engine
 * registers an import for each definition that a file reads from another
 * file, so the class exists for the engine and renders nothing.
 */
export class BloodImport extends ImportBase {
  path: string

  constructor(path: string) {
    super()
    this.path = path
  }

  override mergeKey(): string {
    return this.path
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): BloodImport {
    return this
  }

  override toString(): string {
    return ''
  }
}
