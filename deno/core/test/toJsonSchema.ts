/**
 * A parsed OAS class written back out as OpenAPI JSON, for tests and for the
 * scripts that compare a parse with its source document.
 *
 * This was a `toJsonSchema` method on each class. No generator and no run
 * called it, and each field change had to be repeated in 25 methods, so it is
 * one function here. `core/test/` is not published.
 *
 * It does not write everything a class holds: not the keywords next to a
 * reference (skmtc/skmtc#338), and not all of an intersection's.
 */
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { omitEmpty } from '@/helpers/omitEmpty.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { toWrittenFlag } from '@/oas/writtenFlags.ts'
import { OasArray } from '@/oas/array/Array.ts'
import { OasBoolean } from '@/oas/boolean/Boolean.ts'
import { OasExample } from '@/oas/example/Example.ts'
import { OasHeader } from '@/oas/header/Header.ts'
import { OasInteger } from '@/oas/integer/Integer.ts'
import { OasIntersection } from '@/oas/intersection/Intersection.ts'
import { OasLink } from '@/oas/link/Link.ts'
import { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import { OasNumber } from '@/oas/number/Number.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { namesNothing } from '@/oas/operation/toEffectiveParameters.ts'
import { OasParameter } from '@/oas/parameter/Parameter.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import type { OasRefData } from '@/oas/ref/ref-types.ts'
import { OasRequestBody } from '@/oas/requestBody/RequestBody.ts'
import { OasResponse } from '@/oas/response/Response.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { OasSecurityRequirement } from '@/oas/securityRequirement/SecurityRequirement.ts'
import {
  type ApiKeySecuritySchemeJson,
  type HttpSecuritySchemeJson,
  OasApiKeySecurityScheme,
  OasHttpSecurityScheme,
  type OasSecurityScheme,
  OasOAuth2SecurityScheme,
  OasOpenIdSecurityScheme,
  type OAuth2SecuritySchemeJson,
  type OpenIdSecuritySchemeJson
} from '@/oas/securitySchemes/SecurityScheme.ts'
import { OasServer } from '@/oas/server/Server.ts'
import type { OasServerVariable } from '@/oas/serverVariable/ServerVariable.ts'
import { OasString } from '@/oas/string/String.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'

/** How {@link toJsonSchema} writes a reference. */
export type ToJsonSchemaOptions = {
  /** True to write the target of a reference in its place. */
  resolve: boolean
  /**
   * Writes a class in place of this function, at any depth. `undefined`
   * leaves the class to this function.
   */
  write?: (node: JsonNode, options: ToJsonSchemaOptions) => WrittenJson | undefined
}

/** What a `write` option gives: any JSON object. */
type WrittenJson = Record<string, unknown>

type RefType = OasRefData['refType']

/** A reference to any kind of component. */
type AnyRef = { [Kind in RefType]: OasRef<Kind> }[RefType]

/** A schema, or a reference to one. */
type SchemaNode = OasSchema | OasRef<'schema'>

/** Every class {@link toJsonSchema} can write. */
export type JsonNode =
  | OasSchema
  | OasExample
  | OasHeader
  | OasLink
  | OasMediaType
  | OasOperation
  | OasParameter
  | OasRequestBody
  | OasResponse
  | OasSecurityRequirement
  | OasSecurityScheme
  | OasServer
  | OasServerVariable
  | AnyRef

type ExampleJson = OpenAPIV3.ExampleObject & { dataValue?: unknown; serializedValue?: string }
type ResponseJson = OpenAPIV3.ResponseObject & { summary?: string }
type ServerJson = OpenAPIV3.ServerObject & { name?: string }
type SecuritySchemeJson =
  | HttpSecuritySchemeJson
  | ApiKeySecuritySchemeJson
  | OAuth2SecuritySchemeJson
  | OpenIdSecuritySchemeJson

/** Every shape {@link toJsonSchema} can give. */
type NodeJson =
  | OpenAPIV3.SchemaObject
  | OpenAPIV3.ReferenceObject
  | ExampleJson
  | OpenAPIV3.HeaderObject
  | OpenAPIV3.LinkObject
  | OpenAPIV3.MediaTypeObject
  | OpenAPIV3.OperationObject
  | OpenAPIV3.ParameterObject
  | OpenAPIV3.RequestBodyObject
  | ResponseJson
  | OpenAPIV3.SecurityRequirementObject
  | SecuritySchemeJson
  | ServerJson
  | OpenAPIV3.ServerVariableObject
  | WrittenJson

const NO_RESOLVE: ToJsonSchemaOptions = { resolve: false }

/** The 3.1 and 3.2 `examples` array, which the 3.0-typed schema objects do not have. */
type WithExamples = { examples?: JsonValue[] }

const toSchemaJson = (schema: Maybe<SchemaNode>, options: ToJsonSchemaOptions) => {
  return schema.map(node => toJsonSchema(node, options)).valueOr(undefined)
}

const toExamplesJson = (
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>,
  options: ToJsonSchemaOptions
) => {
  return omitEmpty(
    Object.fromEntries(Object.entries(examples).map(([name, example]) => [name, toJsonSchema(example, options)]))
  )
}

const toContentJson = (content: Readonly<Record<string, OasMediaType>>, options: ToJsonSchemaOptions) => {
  return Object.fromEntries(
    Object.entries(content).map(([mediaType, mediaTypeObject]) => [mediaType, toJsonSchema(mediaTypeObject, options)])
  )
}

const toArrayJson = (node: OasArray, options: ToJsonSchemaOptions): OpenAPIV3.ArraySchemaObject & WithExamples => ({
  type: 'array',
  items: toJsonSchema(node.items, options),
  title: omitNothing(node.title),
  enum: omitNothing(node.enums),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  maxItems: omitNothing(node.maxItems),
  minItems: omitNothing(node.minItems),
  uniqueItems: node.uniqueItems || undefined,
  default: omitNothing(node.defaultValue),
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly')
})

const toBooleanJson = (node: OasBoolean): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  type: 'boolean',
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  enum: omitNothing(node.enums),
  default: omitNothing(node.default),
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly'),
  deprecated: toWrittenFlag(node, 'deprecated')
})

const toIntegerJson = (node: OasInteger): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  type: 'integer',
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  format: omitNothing(node.format),
  enum: omitNothing(node.enums),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  multipleOf: omitNothing(node.multipleOf),
  maximum: omitNothing(node.maximum),
  exclusiveMaximum: node.exclusiveMaximum || undefined,
  minimum: omitNothing(node.minimum),
  exclusiveMinimum: node.exclusiveMinimum || undefined,
  default: omitNothing(node.default),
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly')
})

const toNumberJson = (node: OasNumber): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  type: 'number',
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  enum: omitNothing(node.enums),
  format: omitNothing(node.format),
  multipleOf: omitNothing(node.multipleOf),
  maximum: omitNothing(node.maximum),
  exclusiveMaximum: node.exclusiveMaximum || undefined,
  minimum: omitNothing(node.minimum),
  exclusiveMinimum: node.exclusiveMinimum || undefined,
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly')
})

const toStringJson = (node: OasString): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  type: 'string',
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  format: omitNothing(node.format),
  enum: omitNothing(node.enums),
  maxLength: omitNothing(node.maxLength),
  minLength: omitNothing(node.minLength),
  pattern: omitNothing(node.pattern),
  default: omitNothing(node.default),
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly')
})

/** An object that says nothing about other properties is written closed. */
const toAdditionalPropertiesJson = (node: OasObject, options: ToJsonSchemaOptions) => {
  const { additionalProperties } = node

  if (additionalProperties === null || additionalProperties === undefined) {
    return false
  }

  return typeof additionalProperties === 'boolean' ? additionalProperties : toJsonSchema(additionalProperties, options)
}

const toObjectJson = (node: OasObject, options: ToJsonSchemaOptions): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  type: 'object',
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  properties: omitEmpty(
    Object.fromEntries(
      Object.entries(node.properties).flatMap(([key, value]) =>
        value.type === 'custom' ? [] : [[key, toJsonSchema(value, options)]]
      )
    )
  ),
  required: omitEmpty([...node.required]),
  maxProperties: omitNothing(node.maxProperties),
  minProperties: omitNothing(node.minProperties),
  enum: omitNothing(node.enums),
  additionalProperties: toAdditionalPropertiesJson(node, options),
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly'),
  deprecated: toWrittenFlag(node, 'deprecated')
})

const toIntersectionJson = (node: OasIntersection, options: ToJsonSchemaOptions): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  readOnly: toWrittenFlag(node, 'readOnly'),
  writeOnly: toWrittenFlag(node, 'writeOnly'),
  deprecated: toWrittenFlag(node, 'deprecated'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  default: omitNothing(node.default),
  allOf: node.members.map(member => toJsonSchema(member, options))
})

const toUnionJson = (node: OasUnion, options: ToJsonSchemaOptions): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  nullable: toWrittenFlag(node, 'nullable'),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples),
  default: omitNothing(node.default),
  oneOf: node.members.map(member => toJsonSchema(member, options))
})

const toUnknownJson = (node: OasUnknown): OpenAPIV3.NonArraySchemaObject & WithExamples => ({
  title: omitNothing(node.title),
  description: omitNothing(node.description),
  example: omitNothing(node.example),
  examples: omitNothing(node.examples)
})

const toExampleJson = (node: OasExample): ExampleJson => ({
  summary: omitNothing(node.summary),
  description: omitNothing(node.description),
  value: omitNothing(node.value),
  ...omitNothing(node.dataValue.map(dataValue => ({ dataValue }))),
  ...omitNothing(node.serializedValue.map(serializedValue => ({ serializedValue }))),
  // Without this an `externalValue`-only example round-trips to an Example
  // Object holding neither an inline value nor a pointer to one.
  externalValue: omitNothing(node.externalValue)
})

const toHeaderJson = (node: OasHeader, options: ToJsonSchemaOptions): OpenAPIV3.HeaderObject => ({
  description: omitNothing(node.description),
  required: node.required,
  deprecated: node.deprecated,
  schema: toSchemaJson(node.schema, options),
  examples: toExamplesJson(node.examples, options)
})

const toLinkJson = (node: OasLink, options: ToJsonSchemaOptions): OpenAPIV3.LinkObject => ({
  operationRef: omitNothing(node.operationRef),
  operationId: omitNothing(node.operationId),
  parameters: omitEmpty(node.parameters),
  requestBody: node.requestBody,
  description: omitNothing(node.description),
  server: omitNothing(node.server.map(server => toJsonSchema(server, options)))
})

const toMediaTypeJson = (node: OasMediaType, options: ToJsonSchemaOptions): OpenAPIV3.MediaTypeObject => ({
  schema: toSchemaJson(node.schema, options),
  examples: toExamplesJson(node.examples, options)
})

/**
 * @throws {DanglingRefError} when a parameter is a reference that names
 * nothing: written out, it would name nothing.
 */
const toOperationJson = (node: OasOperation, options: ToJsonSchemaOptions): OpenAPIV3.OperationObject => {
  // The path item's parameters too: the operation is written on its own.
  const parameters = node.toEffectiveParameters()

  for (const parameter of parameters) {
    if (parameter.isRef() && namesNothing(parameter)) {
      throw new DanglingRefError(parameter.$ref)
    }
  }

  return {
    tags: omitEmpty([...node.tags]),
    summary: omitNothing(node.summary),
    description: omitNothing(node.description),
    operationId: omitNothing(node.operationId),
    parameters: omitEmpty(parameters.map(parameter => toJsonSchema(parameter, options))),
    requestBody: node.requestBody.map(body => toJsonSchema(body, options)).valueOr(undefined),
    responses: Object.fromEntries(
      Object.entries(node.responses).map(([key, value]) => [key, toJsonSchema(value, options)])
    ),
    security: omitNothing(node.security)?.map(security => toJsonSchema(security)),
    deprecated: toWrittenFlag(node, 'deprecated'),
    ...node.extensionFields
  }
}

const toParameterJson = (node: OasParameter, options: ToJsonSchemaOptions): OpenAPIV3.ParameterObject => ({
  name: node.name,
  in: node.location,
  description: omitNothing(node.description),
  required: toWrittenFlag(node, 'required'),
  deprecated: toWrittenFlag(node, 'deprecated'),
  allowEmptyValue: toWrittenFlag(node, 'allowEmptyValue'),
  allowReserved: toWrittenFlag(node, 'allowReserved'),
  schema: toSchemaJson(node.schema, options),
  examples: toExamplesJson(node.examples, options),
  content: omitEmpty(toContentJson(node.content, options)),
  style: omitNothing(node.style),
  explode: toWrittenFlag(node, 'explode')
})

const toRequestBodyJson = (node: OasRequestBody, options: ToJsonSchemaOptions): OpenAPIV3.RequestBodyObject => ({
  description: omitNothing(node.description),
  content: toContentJson(node.content, options),
  required: toWrittenFlag(node, 'required')
})

const toResponseJson = (node: OasResponse, options: ToJsonSchemaOptions): ResponseJson => ({
  summary: omitNothing(node.summary),
  // OpenAPI 3.0 and 3.1 require a description.
  description: omitNothing(node.description) ?? '',
  headers: omitEmpty(
    Object.fromEntries(
      Object.entries(node.headers).map(([header, headerObject]) => [header, toJsonSchema(headerObject, options)])
    )
  ),
  content: omitEmpty(toContentJson(node.content, options))
})

const toHttpSecuritySchemeJson = (node: OasHttpSecurityScheme): HttpSecuritySchemeJson => ({
  type: 'http',
  description: omitNothing(node.description),
  ...(node.deprecated === undefined ? {} : { deprecated: node.deprecated }),
  scheme: node.scheme,
  bearerFormat: omitNothing(node.bearerFormat)
})

const toApiKeySecuritySchemeJson = (node: OasApiKeySecurityScheme): ApiKeySecuritySchemeJson => ({
  type: 'apiKey',
  ...(node.deprecated === undefined ? {} : { deprecated: node.deprecated }),
  name: node.name,
  in: node.location
})

/** The part of an OAuth2 flow that can be absent. */
type FlowRefreshUrl = {
  refreshUrl: Maybe<string>
}

const toFlowJson = <Flow extends FlowRefreshUrl>({ refreshUrl, ...flow }: Flow) => ({
  ...flow,
  ...omitNothing(refreshUrl.map(url => ({ refreshUrl: url })))
})

const toOAuth2SecuritySchemeJson = (node: OasOAuth2SecurityScheme): OAuth2SecuritySchemeJson => ({
  type: 'oauth2',
  description: omitNothing(node.description),
  ...(node.deprecated === undefined ? {} : { deprecated: node.deprecated }),
  ...omitNothing(node.oauth2MetadataUrl.map(oauth2MetadataUrl => ({ oauth2MetadataUrl }))),
  flows: {
    authorizationCode: omitNothing(node.flows.authorizationCode.map(flow => toFlowJson(flow))),
    clientCredentials: omitNothing(node.flows.clientCredentials.map(flow => toFlowJson(flow))),
    implicit: omitNothing(node.flows.implicit.map(flow => toFlowJson(flow))),
    password: omitNothing(node.flows.password.map(flow => toFlowJson(flow))),
    ...omitNothing(
      node.flows.deviceAuthorization.map(({ scopes, ...flow }) => ({
        deviceAuthorization: {
          ...toFlowJson(flow),
          ...omitNothing(scopes.map(scopes => ({ scopes })))
        }
      }))
    )
  }
})

const toOpenIdSecuritySchemeJson = (node: OasOpenIdSecurityScheme): OpenIdSecuritySchemeJson => ({
  type: 'openIdConnect',
  description: omitNothing(node.description),
  ...(node.deprecated === undefined ? {} : { deprecated: node.deprecated }),
  openIdConnectUrl: node.openIdConnectUrl
})

const toServerJson = (node: OasServer, options: ToJsonSchemaOptions): ServerJson => ({
  description: omitNothing(node.description),
  ...omitNothing(node.name.map(name => ({ name }))),
  url: node.url,
  variables: omitEmpty(
    Object.fromEntries(
      Object.entries(node.variables).map(([name, variable]) => [name, toJsonSchema(variable, options)])
    )
  )
})

const toServerVariableJson = (node: OasServerVariable): OpenAPIV3.ServerVariableObject => ({
  description: omitNothing(node.description),
  default: node.default,
  enum: omitNothing(node.enums)
})

/**
 * A reference as `{ $ref }`, or with `resolve` the schema at its site. The
 * keywords next to the reference are not written (skmtc/skmtc#338).
 */
const toRefJson = (node: AnyRef, options: ToJsonSchemaOptions): NodeJson => {
  return options.resolve ? toJsonSchema(node.resolve(), options) : node.toJSON()
}

export function toJsonSchema(node: OasArray, options?: ToJsonSchemaOptions): OpenAPIV3.ArraySchemaObject & WithExamples
export function toJsonSchema(
  node: OasObject | OasString | OasNumber | OasInteger | OasBoolean | OasUnion | OasIntersection | OasUnknown,
  options?: ToJsonSchemaOptions
): OpenAPIV3.NonArraySchemaObject & WithExamples
export function toJsonSchema(
  node: SchemaNode,
  options?: ToJsonSchemaOptions
): (OpenAPIV3.SchemaObject & WithExamples) | OpenAPIV3.ReferenceObject
export function toJsonSchema(node: OasExample, options?: ToJsonSchemaOptions): ExampleJson
export function toJsonSchema(
  node: OasExample | OasRef<'example'>,
  options?: ToJsonSchemaOptions
): ExampleJson | OpenAPIV3.ReferenceObject
export function toJsonSchema(node: OasHeader, options?: ToJsonSchemaOptions): OpenAPIV3.HeaderObject
export function toJsonSchema(
  node: OasHeader | OasRef<'header'>,
  options?: ToJsonSchemaOptions
): OpenAPIV3.HeaderObject | OpenAPIV3.ReferenceObject
export function toJsonSchema(node: OasLink, options?: ToJsonSchemaOptions): OpenAPIV3.LinkObject
export function toJsonSchema(node: OasMediaType, options?: ToJsonSchemaOptions): OpenAPIV3.MediaTypeObject
export function toJsonSchema(node: OasOperation, options?: ToJsonSchemaOptions): OpenAPIV3.OperationObject
export function toJsonSchema(node: OasParameter, options?: ToJsonSchemaOptions): OpenAPIV3.ParameterObject
export function toJsonSchema(
  node: OasParameter | OasRef<'parameter'>,
  options?: ToJsonSchemaOptions
): OpenAPIV3.ParameterObject | OpenAPIV3.ReferenceObject
export function toJsonSchema(node: OasRequestBody, options?: ToJsonSchemaOptions): OpenAPIV3.RequestBodyObject
export function toJsonSchema(
  node: OasRequestBody | OasRef<'requestBody'>,
  options?: ToJsonSchemaOptions
): OpenAPIV3.RequestBodyObject | OpenAPIV3.ReferenceObject
export function toJsonSchema(node: OasResponse, options?: ToJsonSchemaOptions): ResponseJson
export function toJsonSchema(
  node: OasResponse | OasRef<'response'>,
  options?: ToJsonSchemaOptions
): ResponseJson | OpenAPIV3.ReferenceObject
export function toJsonSchema(
  node: OasSecurityRequirement,
  options?: ToJsonSchemaOptions
): OpenAPIV3.SecurityRequirementObject
export function toJsonSchema(node: OasHttpSecurityScheme, options?: ToJsonSchemaOptions): HttpSecuritySchemeJson
export function toJsonSchema(node: OasApiKeySecurityScheme, options?: ToJsonSchemaOptions): ApiKeySecuritySchemeJson
export function toJsonSchema(node: OasOAuth2SecurityScheme, options?: ToJsonSchemaOptions): OAuth2SecuritySchemeJson
export function toJsonSchema(node: OasOpenIdSecurityScheme, options?: ToJsonSchemaOptions): OpenIdSecuritySchemeJson
export function toJsonSchema(node: OasServer, options?: ToJsonSchemaOptions): ServerJson
export function toJsonSchema(node: OasServerVariable, options?: ToJsonSchemaOptions): OpenAPIV3.ServerVariableObject
export function toJsonSchema(node: JsonNode, options?: ToJsonSchemaOptions): NodeJson
export function toJsonSchema(node: JsonNode, options: ToJsonSchemaOptions = NO_RESOLVE): NodeJson {
  const written = options.write?.(node, options)

  if (written !== undefined) return written
  if (node instanceof OasRef) return toRefJson(node, options)
  if (node instanceof OasArray) return toArrayJson(node, options)
  if (node instanceof OasObject) return toObjectJson(node, options)
  if (node instanceof OasString) return toStringJson(node)
  if (node instanceof OasNumber) return toNumberJson(node)
  if (node instanceof OasInteger) return toIntegerJson(node)
  if (node instanceof OasBoolean) return toBooleanJson(node)
  if (node instanceof OasUnion) return toUnionJson(node, options)
  if (node instanceof OasIntersection) return toIntersectionJson(node, options)
  if (node instanceof OasUnknown) return toUnknownJson(node)
  if (node instanceof OasExample) return toExampleJson(node)
  if (node instanceof OasHeader) return toHeaderJson(node, options)
  if (node instanceof OasLink) return toLinkJson(node, options)
  if (node instanceof OasMediaType) return toMediaTypeJson(node, options)
  if (node instanceof OasOperation) return toOperationJson(node, options)
  if (node instanceof OasParameter) return toParameterJson(node, options)
  if (node instanceof OasRequestBody) return toRequestBodyJson(node, options)
  if (node instanceof OasResponse) return toResponseJson(node, options)
  if (node instanceof OasSecurityRequirement) return { ...node.requirement }
  if (node instanceof OasHttpSecurityScheme) return toHttpSecuritySchemeJson(node)
  if (node instanceof OasApiKeySecurityScheme) return toApiKeySecuritySchemeJson(node)
  if (node instanceof OasOAuth2SecurityScheme) return toOAuth2SecuritySchemeJson(node)
  if (node instanceof OasOpenIdSecurityScheme) return toOpenIdSecuritySchemeJson(node)
  if (node instanceof OasServer) return toServerJson(node, options)

  return toServerVariableJson(node)
}
