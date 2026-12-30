import { Maybe, Nothing, Present } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { toDescriptiveText } from '@/parse/descriptiveFields.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
import { isRef } from '@/helpers/refFns.ts'
import {
  oasParameterLocation,
  oasParameterStyle,
  type OasParameterLocation,
  type OasParameterStyle
} from '@/oas/parameter/parameter-types.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toExamplesV3 } from '../example/toExamplesV3.ts'
import { toRefV31 } from '../ref/toRefV31.ts'
import { toOptionalSchemaV3 } from '../schema/toSchemasV3.ts'
import { toOptionalMediaTypeItemsV3 } from '../mediaType/toMediaTypeItemV3.ts'
import { OasParameter } from '@/oas/parameter/Parameter.ts'
import type { ParameterFields } from '@/oas/parameter/Parameter.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import * as v from 'valibot'
import type { StackTrail } from '@/context/StackTrail.ts'
import { isEmptyParameter, logEmptyParameter } from '@/parse/emptyParameter.ts'
import { toMissingParameterSchema } from '@/parse/missingSchema.ts'
import {
  toParameterEntries,
  toPathParameterList,
  type PathParameterList
} from '@/parse/pathParameters.ts'
import { setOwn } from '@/helpers/ownKeys.ts'

export type ToParameterListV3Args = {
  parameters: (OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject)[] | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toParameterListV3 = ({
  parameters,
  stackTrail,
  context
}: ToParameterListV3Args): (OasParameter | OasRef<'parameter'>)[] | undefined =>
  toParameterEntries({ parameters, stackTrail, context })?.flatMap((parameter, index) =>
    toParameterEntryV3({ parameter, index, stackTrail, context })
  )

/**
 * Path-level `parameters`: like {@link toParameterListV3}, but an entry
 * that fails to parse is logged and returned in `broken` instead of
 * throwing.
 */
export const toPathParameterListV3 = ({
  parameters,
  stackTrail,
  context
}: ToParameterListV3Args): PathParameterList<OasParameter | OasRef<'parameter'>> =>
  toPathParameterList({
    parameters,
    stackTrail,
    context,
    toEntry: ({ parameter, index }) => toParameterEntryV3({ parameter, index, stackTrail, context })
  })

type ToParameterEntryV3Args = {
  parameter: OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject
  index: number
  /** Trail that ends in `parameters`. */
  stackTrail: StackTrail
  context: ParseContextType
}

const toParameterEntryV3 = ({
  parameter,
  index,
  stackTrail,
  context
}: ToParameterEntryV3Args): (OasParameter | OasRef<'parameter'>)[] => {
  if (isEmptyParameter(parameter)) {
    stackTrail.trace(`${index}`, st => logEmptyParameter({ parameter, stackTrail: st, context }))
    return []
  }

  const querystringIssue = toQuerystringIssue(parameter)

  if (querystringIssue) {
    context.logIssue({
      key: `${index}`,
      parent: parameter,
      level: 'error',
      message: querystringIssue,
      stackTrail,
      type: 'INVALID_PARAMETER'
    })

    return []
  }

  return [stackTrail.trace(`${index}`, st => toParameterV3({ parameter, stackTrail: st, context }))]
}

/**
 * A `querystring` parameter describes the whole query string, so it must
 * carry `content` with exactly one media type, and no `schema`. Returns
 * the problem, or `undefined` when the parameter is valid or is not a
 * `querystring` parameter.
 */
const toQuerystringIssue = (
  parameter: OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject
): string | undefined => {
  if (isRef(parameter) || parameter.in !== 'querystring') {
    return undefined
  }

  if (parameter.schema || Object.keys(parameter.content ?? {}).length !== 1) {
    return `Parameter '${parameter.name}' in querystring must define content with exactly one media type, and no schema`
  }

  return undefined
}

export type ToParametersV3Args = {
  parameters: Record<string, OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject>
  stackTrail: StackTrail
  context: ParseContextType
}

export const toParametersV3 = ({
  parameters,
  stackTrail,
  context
}: ToParametersV3Args): Record<string, OasParameter | OasRef<'parameter'>> => {
  const output: Record<string, OasParameter | OasRef<'parameter'>> = {}
  const entries = Object.entries(parameters)
  for (const [key, parameter] of entries) {
    if (isEmptyParameter(parameter)) {
      stackTrail.trace(key, st => logEmptyParameter({ parameter, stackTrail: st, context }))
      continue
    }

    const parsed = tryParseAt({
      stackTrail,
      key,
      context,
      type: 'INVALID_PARAMETER',
      parent: parameter,
      fn: st => toParameterV3({ parameter, stackTrail: st, context })
    })
    if (parsed !== undefined) {
      setOwn(output, key, parsed)
    }
  }
  return output
}

export type ToOptionalParametersV3Args = {
  parameters: Record<string, OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject> | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toOptionalParametersV3 = ({
  parameters,
  stackTrail,
  context
}: ToOptionalParametersV3Args): Record<string, OasParameter | OasRef<'parameter'>> | undefined => {
  if (!parameters) {
    return undefined
  }

  return toParametersV3({ parameters, stackTrail, context })
}

export type ToParameterV3Args = {
  parameter: OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject
  stackTrail: StackTrail
  context: ParseContextType
}

const toParameterV3 = ({
  parameter,
  stackTrail,
  context
}: ToParameterV3Args): OasParameter | OasRef<'parameter'> => {
  if (isRef(parameter)) {
    return toRefV31({ ref: parameter, refType: 'parameter', stackTrail, context })
  }

  const querystringIssue = toQuerystringIssue(parameter)

  if (querystringIssue) {
    throw new Error(querystringIssue)
  }

  const {
    name,
    in: location,
    description,
    required,
    deprecated,
    allowEmptyValue,
    allowReserved,
    schema,
    example,
    examples,
    content,
    style,
    explode,
    ...skipped
  } = parameter

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: parameter,
    context,
    stackTrail,
    parentType: 'parameter'
  })

  const parsedLocation = v.parse(oasParameterLocation, location)

  if (parsedLocation === 'path' && !required) {
    console.warn(`Path parameters must be required`)
  }

  // Set missing 'required' to true for path parameters and false for others
  const defaultRequired =
    typeof required === 'undefined' ? (parsedLocation === 'path' ? true : false) : required

  const parsedStyle = stackTrail.trace('style', st =>
    toStyle({ style, location: parsedLocation, stackTrail: st })
  )

  const fields: ParameterFields = {
    name,
    location: parsedLocation,
    description: toProse(toDescriptiveText({ key: 'description', value: description, stackTrail, context })),
    required: defaultRequired,
    deprecated,
    style: Maybe.fromUndefined(parsedStyle),
    explode: stackTrail.trace('explode', st =>
      toExplode({ explode, style: parsedStyle, stackTrail: st })
    ),
    allowEmptyValue,
    allowReserved,
    schema: Maybe.fromUndefined(
      stackTrail.trace('schema', st => toOptionalSchemaV3({ schema, stackTrail: st, context }))
    ),
    // toExamplesV3 traces `examples` (or `example`) itself.
    examples: toExamplesV3({
      examples,
      example,
      holderName: `${name}-${parsedLocation}`,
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
    fields.schema = new Present(
      toMissingParameterSchema({
        parameter,
        name,
        location: parsedLocation,
        stackTrail,
        context
      })
    )
  }

  return context.withStackTrail(stackTrail, () => new OasParameter(fields, context))
}

export type ToStyleArgs = {
  style: string | undefined
  location: OasParameterLocation
  stackTrail: StackTrail
}

const toStyle = ({ style, location, stackTrail }: ToStyleArgs): OasParameterStyle | undefined => {
  const parsed = v.parse(v.optional(oasParameterStyle), style)

  if (parsed === 'cookie' && location !== 'cookie') {
    throw new Error(`Style 'cookie' is only allowed for cookie parameters, not ${location}`)
  }

  if (parsed !== undefined) {
    return parsed
  }

  switch (location) {
    case 'path':
    case 'header':
      return 'simple'
    case 'query':
    case 'cookie':
      return 'form'
    case 'querystring':
      // A querystring parameter is serialized by its `content` media type.
      return undefined
    default: {
      const _exhaustive: never = location
      throw new Error(`Unhandled location: ${_exhaustive}`)
    }
  }
}

export type ToExplodeArgs = {
  explode: boolean | undefined
  style: OasParameterStyle | undefined
  stackTrail: StackTrail
}

const toExplode = ({ explode, style, stackTrail }: ToExplodeArgs): boolean => {
  if (explode !== undefined) {
    return explode
  }

  switch (style) {
    case 'form':
    case 'cookie':
      return true
    default:
      return false
  }
}
