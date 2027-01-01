import { Maybe } from '@/dsl/Nothing.ts'
import type { SchemaForm } from '@/extract/splitSchemaForms.ts'
import type { RefPlace } from '@/helpers/refFns.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import { fromJsonPointer, toJsonPointer } from '@/types/JsonPointer.ts'

/** For each document, each component schema that is a request form or a response form, by its key. */
const schemaForms = new WeakMap<OasDocument, Map<string, SchemaForm>>()

/** @internal Records the component schemas of `document` that are the form of a component for one side. */
export const recordSchemaForms = (document: OasDocument, forms: Record<string, SchemaForm>): void => {
  schemaForms.set(document, new Map(Object.entries(forms)))
}

/**
 * @internal
 * `pointer` with the key of a form replaced by the key of the component that
 * the author wrote: `#/components/schemas/RecordRequest/properties/name` is
 * at `#/components/schemas/Record/properties/name` in the document as given.
 */
export const toWrittenSchemaPointer = (document: OasDocument | undefined, pointer: string): string => {
  const forms = document === undefined ? undefined : schemaForms.get(document)
  const [components, bucket, key, ...below] = forms === undefined || forms.size === 0 ? [] : fromJsonPointer(pointer) ?? []
  const form = components === 'components' && bucket === 'schemas' && key !== undefined ? forms?.get(key) : undefined

  return form === undefined ? pointer : toJsonPointer(['components', 'schemas', form.source, ...below])
}

/** @internal The form that the schema at `refPath`/`refName` of `document` is, when the parser made it from a component that both sides use. */
export const toSchemaForm = (document: OasDocument, { refName, refPath }: RefPlace): Maybe<SchemaForm> =>
  Maybe.fromUndefined(refPath === '#/components/schemas' ? schemaForms.get(document)?.get(refName) : undefined)
