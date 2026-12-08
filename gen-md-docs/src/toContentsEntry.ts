import type { OasOperation } from '@skmtc/core/OasOperation'
import type { ContentsEntry } from './snippets/DocsContents.ts'
import { toKebabCase } from './paths.ts'

/** The folder of an operation's primary tag, or '' when it has none. */
export const toTagFolder = (operation: OasOperation): string => {
  const tag = operation.tags?.[0]

  return tag ? toKebabCase(tag) : ''
}

/** What a contents page and the catalog say about one operation, from its document's path. */
export const toContentsEntry = (operation: OasOperation, documentPath: string): ContentsEntry => {
  const link = documentPath.replace('@/docs/', '')
  const slash = link.lastIndexOf('/')

  return {
    tags: operation.tags ?? [],
    tagFolder: toTagFolder(operation),
    file: slash >= 0 ? link.slice(slash + 1) : link,
    link,
    title:
      operation.summary ??
      operation.operationId ??
      `${operation.method.toUpperCase()} ${operation.path}`,
    method: operation.method.toUpperCase(),
    path: operation.path,
    operationId: operation.operationId
  }
}
