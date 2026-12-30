import { Maybe, Nothing, Present } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { toDescriptiveText } from '@/parse/descriptiveFields.ts'
import { toExamplesV3 } from '../example/toExamplesV3.ts'
import { toRefV31 } from '../ref/toRefV31.ts'
import { toOptionalSchemaV3 } from '../schema/toSchemasV3.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { isRef } from '@/helpers/refFns.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toOptionalMediaTypeItemsV3 } from '../mediaType/toMediaTypeItemV3.ts'
import { OasHeader } from '@/oas/header/Header.ts'
import type { HeaderFields } from '@/oas/header/Header.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { toComponentEntries } from '@/parse/toComponentEntries.ts'
import { toMissingHeaderSchema } from '@/parse/missingSchema.ts'
import { setOwn } from '@/helpers/ownKeys.ts'
export type ToHeadersV3Args = {
  headers: Record<string, OpenAPIV3.ReferenceObject | OpenAPIV3.HeaderObject> | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toHeadersV3 = ({
  headers,
  stackTrail,
  context
}: ToHeadersV3Args): Record<string, OasHeader | OasRef<'header'>> | undefined => {
  if (!headers) {
    return undefined
  }

  const output: Record<string, OasHeader | OasRef<'header'>> = {}
  const entries = Object.entries(headers)

  for (const [key, value] of entries) {
    const parsed = stackTrail.trace(key, st =>
      toHeaderV3({ header: value, name: key, stackTrail: st, context })
    )
    setOwn(output, key, parsed)
  }

  return output
}

export type ToComponentHeadersV3Args = {
  headers: Record<string, OpenAPIV3.ReferenceObject | OpenAPIV3.HeaderObject> | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Parse `components.headers`. Each entry parses inside its own boundary: a
 * broken one is dropped with an INVALID_HEADER error, and the others are
 * kept. Headers inside a response stay with {@link toHeadersV3}, where a
 * broken header drops the response.
 */
export const toComponentHeadersV3 = ({
  headers,
  stackTrail,
  context
}: ToComponentHeadersV3Args): Record<string, OasHeader | OasRef<'header'>> | undefined => {
  if (!headers) {
    return undefined
  }

  return toComponentEntries({
    entries: headers,
    stackTrail,
    context,
    type: 'INVALID_HEADER',
    label: 'Header',
    parse: ({ key, entry, stackTrail: st }) =>
      toHeaderV3({ header: entry, name: key, stackTrail: st, context })
  })
}

export type ToHeaderV3Args = {
  header: OpenAPIV3.ReferenceObject | OpenAPIV3.HeaderObject
  /** The header's name, for the warning about `example` next to `examples` */
  name: string
  stackTrail: StackTrail
  context: ParseContextType
}

const toHeaderV3 = ({
  header,
  name,
  stackTrail,
  context
}: ToHeaderV3Args): OasHeader | OasRef<'header'> => {
  if (isRef(header)) {
    return toRefV31({ ref: header, refType: 'header', stackTrail, context })
  }

  const { description, required, deprecated, schema, example, examples, content, ...skipped } =
    header

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: header,
    context,
    stackTrail,
    parentType: 'header'
  })

  const fields: HeaderFields = {
    description: toProse(toDescriptiveText({ key: 'description', value: description, stackTrail, context })),
    required,
    deprecated,
    schema: Maybe.fromUndefined(
      stackTrail.trace('schema', st => toOptionalSchemaV3({ schema, stackTrail: st, context }))
    ),
    examples: toExamplesV3({
      examples,
      example,
      holderName: name,
      stackTrail,
      context
    }),
    content: stackTrail.trace('content', st =>
      toOptionalMediaTypeItemsV3({ content, stackTrail: st, context })
    ),
    extensionFields
  }

  // A `null` schema or content reads as absent; a boolean schema does not.
  if (typeof schema !== 'boolean' && Nothing.is(fields.schema) && fields.content === undefined) {
    fields.schema = new Present(toMissingHeaderSchema({ header, name, stackTrail, context }))
  }

  return new OasHeader(fields)
}
