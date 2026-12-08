import { CodeFileBase } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { ImportBase } from '@skmtc/core/ImportBase'
import type { ReExportBase } from '@skmtc/core/ReExportBase'
import { MdFileIndex } from './MdFileIndex.ts'

type MdFileArgs = {
  path: string
}

/**
 * One operation's Markdown document: the document itself, then the sections
 * it links to — its referenced types — under `## Referenced types`, in
 * alphabetical order of their names (ignoring case, then by case), so the
 * order does not depend on which type was reached first.
 *
 * Its definitions are an {@link MdFileIndex}, which holds the one-document
 * rule.
 *
 * Markdown has no imports: a reference inside a document is an anchor link,
 * and every type a document links to is written into that document.
 */
export class MdFile extends CodeFileBase {
  index: MdFileIndex

  constructor({ path }: MdFileArgs) {
    super({ path })

    this.index = new MdFileIndex({ path })
  }

  // deno-lint-ignore skmtc/method-discipline -- MdFile is a file (a CodeFileBase the engine writes into), not a producer; the rule reads `…Base` as a projection base.
  override addImports(imports: ImportBase[]): void {
    throw new Error(
      `${this.path}: Markdown has no imports (${imports.length} given). A type a document links to is written into that document.`
    )
  }

  // deno-lint-ignore skmtc/method-discipline -- MdFile is a file (a CodeFileBase the engine writes into), not a producer; the rule reads `…Base` as a projection base.
  override addReExports(_reExports: ReExportBase[]): void {
    throw new Error(`${this.path}: Markdown has no re-exports.`)
  }

  override toString(): string {
    const { document, sections } = this.index

    if (document === undefined) {
      // deno-lint-ignore skmtc/tostring-purity -- MdFile is a file (a CodeFileBase the engine writes into), not a producer; the rule reads `…Base` as a projection base. A file without its document is an engine fault, reported here.
      throw new Error(`${this.path}: a Markdown file needs its document`)
    }

    const sorted: DefinitionBase[] = [...sections.values()].toSorted((a, b) =>
      compareNames(a.identifier.name, b.identifier.name)
    )

    return sorted.length > 0
      ? `${document}\n\n## Referenced types\n\n${sorted.join('\n\n')}`
      : `${document}`
  }
}

/** Alphabetical order, ignoring case first, so `apiKey` comes before `User`; then by case, so the order is total. */
const compareNames = (a: string, b: string): number => {
  const folded = compareCodeUnits(a.toLowerCase(), b.toLowerCase())

  return folded !== 0 ? folded : compareCodeUnits(a, b)
}

const compareCodeUnits = (a: string, b: string): number => {
  if (a < b) {
    return -1
  }

  return a > b ? 1 : 0
}
