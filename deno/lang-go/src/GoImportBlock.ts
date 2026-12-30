import { List } from '@skmtc/core/List'
import type { GoImport, GoImportGroup } from '@/src/GoImport.ts'
import { GoIndented } from '@/src/GoIndented.ts'

/**
 * The imports of a file: the standard library, a blank line, then every
 * other package. A file with no import has no block. An import of a file of
 * the project renders nothing, and is in neither group.
 *
 * ```go
 * import (
 * 	"context"
 * 	"net/http"
 *
 * 	"github.com/google/go-querystring/query"
 * )
 * ```
 */
export class GoImportBlock {
  /** The imports of each group, sorted by path and then by alias, as `gofmt` sorts. */
  imports: Record<GoImportGroup, GoImport[]> = { standard: [], external: [], project: [] }

  /** The two groups that render. They read their imports then: an import can arrive until the file renders. */
  groups: List = new List([
    new List(this.imports.standard, '\n'),
    new List(this.imports.external, '\n')
  ], '\n\n')

  /** Puts an import in its place in its group. */
  add(importEntry: GoImport): void {
    const group = this.imports[importEntry.group]
    const place = group.findIndex(({ sortKey }) => sortKey > importEntry.sortKey)

    group.splice(place === -1 ? group.length : place, 0, importEntry)
  }

  isNothing(): boolean {
    return this.groups.isNothing()
  }

  toString(): string {
    return `import (
${new GoIndented(this.groups)}
)`
  }
}
