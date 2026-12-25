import { toProse } from '@/helpers/toProse.ts'
import { toDescriptiveText } from '@/parse/descriptiveFields.ts'
import { toRecordForKeys } from '@/helpers/toSparseRecord.ts'
import { toRefV31 } from '../ref/toRefV31.ts'
import { toHeadersV3 } from '../header/toHeadersV3.ts'
import { toLinksV3 } from '../link/toLinksV3.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { isRef } from '@/helpers/refFns.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toOptionalMediaTypeItemsV3 } from '../mediaType/toMediaTypeItemV3.ts'
import { OasResponse } from '@/oas/response/Response.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { logBodyMediaTypes } from '@/parse/logBodyMediaTypes.ts'
import { toPresentResponses } from '@/parse/toPresentResponses.ts'
import { setOwn } from '@/helpers/ownKeys.ts'

/** A 3.2 Response Object: the 3.0 shape plus `summary`. */
export type ResponseObjectV32 = OpenAPIV3.ResponseObject & { summary?: string }

/** A 3.2 Responses Object: status code to a 3.2 Response Object or a reference. */
export type ResponsesObjectV32 = Record<string, OpenAPIV3.ReferenceObject | ResponseObjectV32>

export type ToResponsesV3Args = {
  responses?: ResponsesObjectV32 | null
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Parses the `responses` of an operation or webhook. A missing or `null`
 * `responses` reads as no documented responses; see {@link toPresentResponses}.
 */
export const toResponsesV3 = ({
  responses,
  stackTrail,
  context
}: ToResponsesV3Args): Record<string, OasResponse | OasRef<'response'>> => {
  const present = toPresentResponses({ responses, stackTrail, context })

  return present === undefined
    ? {}
    : toResponseEntriesV3({ responses: present, stackTrail, context })
}

type ToResponseEntriesV3Args = {
  responses: ResponsesObjectV32
  stackTrail: StackTrail
  context: ParseContextType
}

const toResponseEntriesV3 = ({
  responses,
  stackTrail,
  context
}: ToResponseEntriesV3Args): Record<string, OasResponse | OasRef<'response'>> => {
  const entries = Object.entries(responses)
  // Sparse when a key is a status code: see `toSparseRecord`. Names such as `NotFound`, `default` and `2XX` get a plain record.
  const output = toRecordForKeys<OasResponse | OasRef<'response'>>(entries.map(([key]) => key))

  for (const [key, value] of entries) {
    const parsed = tryParseAt({
      stackTrail,
      key,
      context,
      type: 'INVALID_RESPONSE',
      parent: value,
      fn: st => toResponseV3({ response: value, stackTrail: st, context })
    })
    if (parsed !== undefined) {
      setOwn(output, key, parsed)
    }
  }
  return output
}

export type ToOptionalResponsesV3Args = {
  responses: ResponsesObjectV32 | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toOptionalResponsesV3 = ({
  responses,
  stackTrail,
  context
}: ToOptionalResponsesV3Args): Record<string, OasResponse | OasRef<'response'>> | undefined => {
  if (!responses) {
    return undefined
  }

  return toResponseEntriesV3({ responses, stackTrail, context })
}

export type ToResponseV3Args = {
  response: OpenAPIV3.ReferenceObject | ResponseObjectV32
  stackTrail: StackTrail
  context: ParseContextType
}

export const toResponseV3 = ({
  response,
  stackTrail,
  context
}: ToResponseV3Args): OasResponse | OasRef<'response'> => {
  if (isRef(response)) {
    return toRefV31({ ref: response, refType: 'response', stackTrail, context })
  }

  const { summary, description, headers, links, content, ...skipped } = response

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: response,
    context,
    stackTrail,
    parentType: 'response'
  })

  const parsedHeaders = stackTrail.trace('headers', st =>
    toHeadersV3({ headers, stackTrail: st, context })
  )
  const parsedLinks = stackTrail.trace('links', st => toLinksV3({ links, stackTrail: st, context }))
  const parsedContent = stackTrail.trace('content', st =>
    toOptionalMediaTypeItemsV3({ content, stackTrail: st, context })
  )

  const parsed = context.withStackTrail(
    stackTrail,
    () =>
      new OasResponse(
        {
          summary: toProse(toDescriptiveText({ key: 'summary', value: summary, stackTrail, context })),
          description: toProse(toDescriptiveText({
            key: 'description',
            value: description,
            stackTrail,
            context
          })),
          headers: parsedHeaders,
          links: parsedLinks,
          content: parsedContent,
          extensionFields
        },
        context
      )
  )

  logBodyMediaTypes({ content: parsedContent, stackTrail, context })

  return parsed
}
