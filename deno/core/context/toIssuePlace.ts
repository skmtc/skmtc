import type { OperationPlace } from '@/oas/document/documentSource.ts'
import type { GeneratorEntry } from '@/types/GeneratorType.ts'
import { toDocumentFrames } from '@/context/documentTrail.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { isMethod } from '@/types/Method.ts'

/** An operation or a webhook of the document. `path` is the name of a webhook. */
export type IssuePlace = OperationPlace & {
  /** The `type` of the entries that take it. */
  type: Exclude<GeneratorEntry['type'], 'model'>
}

const placeTypes = new Map<string, IssuePlace['type']>([
  ['paths', 'oasOperation'],
  ['webhooks', 'webhook']
])

/**
 * The operation or the webhook that the `location` of a parse issue is at or
 * below. `undefined` for any other location, such as a component or a path item.
 */
export const toIssuePlace = (location: string): IssuePlace | undefined => {
  const [root, path, method] = toDocumentFrames(StackTrail.fromString(location).stackTrail)
  const type = placeTypes.get(root)

  return type !== undefined && isMethod(method) ? { type, path, method } : undefined
}
