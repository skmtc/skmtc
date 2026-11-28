/**
 * A document whose operations and component schemas are built again when a
 * generator reads them, in a run with `onArtifact`. Internal: `mod.ts` does
 * not list this file.
 */
import type { OasDocument } from '@/oas/document/Document.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { Method } from '@/types/Method.ts'
import type { RefName } from '@/types/RefName.ts'

/** Where an operation is in a document. An `OasOperation` fits it. */
export type OperationPlace = { path: string; method: Method }

/**
 * How the parse context that parsed a document builds one of its operations
 * or component schemas again from the input document. A rebuild records no
 * issue and no ref.
 */
export type DocumentSource = {
  toOperation(place: OperationPlace): OasOperation
  toSchema(name: RefName): OasSchema | OasRef<'schema'>
}

const sources = new WeakMap<OasDocument, DocumentSource>()

/** The parse contexts of runs that give files early, whose documents are built on read. */
const plannedParses = new WeakSet<object>()

/** Marks a parse context, before it parses, as one of a run that gives files early. */
export const markPlannedParse = (parseContext: object): void => {
  plannedParses.add(parseContext)
}

/** Whether `markPlannedParse` marked the parse context. */
export const isPlannedParse = (parseContext: object): boolean => plannedParses.has(parseContext)

/** Each document whose parsed operations were let go, and how to list them all again. */
const unlistedOperations = new WeakMap<OasDocument, () => OasOperation[]>()

/** Keeps how the parse context builds the parts of `document` again. */
export const setDocumentSource = (document: OasDocument, source: DocumentSource): void => {
  sources.set(document, source)
}

/** How the parts of `document` are built again, or `undefined` when its run builds nothing again. */
export const toDocumentSource = (document: OasDocument): DocumentSource | undefined =>
  sources.get(document)

/** `document` has let its parsed operations go: `list` builds every one, the first time they are listed. */
export const setUnlistedOperations = (document: OasDocument, list: () => OasOperation[]): void => {
  unlistedOperations.set(document, list)
}

/** How to list the operations of `document` that were let go, once: after that they are listed. */
export const takeUnlistedOperations = (document: OasDocument): (() => OasOperation[]) | undefined => {
  const list = unlistedOperations.get(document)

  unlistedOperations.delete(document)

  return list
}
