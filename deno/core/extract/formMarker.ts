import type { SchemaForm } from '@/extract/splitSchemaForms.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'

/**
 * The extension that `extractInlineSchemas` writes on each request form and
 * response form of a component schema that it writes into the document. Its
 * value is the {@link SchemaForm}: the key of the component that the author
 * wrote, and the side. The parser reads it, so a parse of that document
 * knows each form, as a parse of the document as given does.
 */
export const FORM_MARKER = 'x-skmtc-form'

const toMarkedForm = (schema: unknown): SchemaForm | undefined => {
  const marker = isPlainObject(schema) ? schema[FORM_MARKER] : undefined

  if (!isPlainObject(marker) || typeof marker.source !== 'string') {
    return undefined
  }

  const { source, side } = marker

  return side === 'request' || side === 'response' ? { source, side } : undefined
}

/** The form of each component schema of a document that has {@link FORM_MARKER}, by its key. */
export const toMarkedSchemaForms = (document: unknown): Record<string, SchemaForm> => {
  const components = isPlainObject(document) ? document.components : undefined
  const schemas = isPlainObject(components) && isPlainObject(components.schemas) ? components.schemas : {}

  return Object.fromEntries(
    Object.entries(schemas).flatMap(([key, schema]) => {
      const form = toMarkedForm(schema)

      return form === undefined ? [] : [[key, form]]
    })
  )
}
