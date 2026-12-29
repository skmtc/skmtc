import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { Maybe, nothing } from '@/dsl/Nothing.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { omitEmpty } from '@/helpers/omitEmpty.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { Method } from '../../types/Method.ts'
import type { OasPathItem } from '../pathItem/PathItem.ts'
import type { OasParameter } from '../parameter/Parameter.ts'
import type { OasRequestBody } from '../requestBody/RequestBody.ts'
import type { OasResponse } from '../response/Response.ts'
import type { OasParameterLocation } from '../parameter/parameter-types.ts'
import type { OasFlatSchema, OasSchema } from '../schema/Schema.ts'
import type { OasRef } from '../ref/Ref.ts'
import { OasObject } from '../object/Object.ts'
import { toPrimaryResponseCode } from '../response/toPrimaryResponseCode.ts'
import type { OasSecurityRequirement } from '../securityRequirement/SecurityRequirement.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import type { OasServer } from '../server/Server.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toEffectiveParameters } from '@/oas/operation/toEffectiveParameters.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'

/**
 * Fields for configuring an OpenAPI operation object.
 *
 * Contains all the properties needed to define a complete OpenAPI operation,
 * including path information, parameters, request/response specifications,
 * security requirements, and metadata.
 */
export type OperationFields = {
  /** The API path for this operation */
  path: string
  /** The HTTP method for this operation */
  method: Method
  /** The parent path item containing this operation */
  pathItem: OasPathItem | undefined
  /**
   * The document that holds this operation. It gives the root `security` and
   * `servers` that {@link OasOperation.toEffectiveSecurity} and
   * {@link OasOperation.toEffectiveServers} fall back to.
   */
  document?: OasDocument | undefined
  /** Unique identifier for the operation */
  operationId?: string | undefined
  /** Brief summary of the operation */
  summary: Maybe<string>
  /** Tags for organizing operations in documentation */
  tags?: readonly string[] | undefined
  /** Detailed description of the operation */
  description: Maybe<string>
  /** Parameters accepted by this operation */
  parameters?: readonly (OasParameter | OasRef<'parameter'>)[] | undefined
  /** Request body specification for this operation */
  requestBody?: OasRequestBody | OasRef<'requestBody'> | undefined
  /** Response specifications mapped by status code */
  responses: Record<string, OasResponse | OasRef<'response'>>
  /** Security requirements for this operation */
  security: Maybe<OasSecurityRequirement[]>
  /** Whether this operation is deprecated */
  deprecated?: boolean | undefined
  /** External documentation for this operation */
  externalDocs?: OasExternalDocs | undefined
  /** OpenAPI specification extensions */
  extensionFields?: Readonly<Record<string, unknown>>
  servers: Maybe<OasServer[]>
}

/**
 * Arguments passed to request body mapping functions.
 */
export type ToRequestBodyMapArgs = {
  /** The ref of the schema of the body: the parser makes that schema a component. */
  schema: OasRef<'schema'>
  requestBody: OasRequestBody
  /** The `content` key the schema was read from. */
  mediaType: string
  /**
   * The media type to send the body as: the explicit media type when one was
   * passed, else `contentType` of `OasRequestBody.toJsonContent` (the
   * JSON-like key, or `application/json` for a body read from `*\/*`).
   */
  contentType: string
}

/**
 * The schema of a parameter, as a property of the parameters object.
 *
 * OpenAPI gives `readOnly` a meaning on a property of a body only, and a
 * parameter is always sent. A document can still mark a shared type
 * `readOnly` and use it for a path parameter, as Cloudflare's does with its
 * identifiers. Such a parameter gets a copy of the schema it reaches, without
 * the keyword. Any other schema is given as it is, so a reference stays a
 * reference.
 *
 * A reference to an object, a union or an intersection stays the reference,
 * `readOnly` or not: the parser makes each of these a component, so a copy
 * cannot be at the position. A reference that names nothing, which the parser
 * keeps when `parse.danglingRefs` lists `schema`, reaches no schema and stays
 * as it is.
 */
const toSentSchema = (schema: OasFlatSchema | OasRef<'schema'>): OasFlatSchema | OasRef<'schema'> => {
  try {
    return schema.isReadOnly() ? toCopyWithoutReadOnly(schema) : schema
  } catch (error) {
    if (DanglingRefError.is(error)) {
      return schema
    }

    throw error
  }
}

const toCopyWithoutReadOnly = (schema: OasFlatSchema | OasRef<'schema'>): OasFlatSchema | OasRef<'schema'> => {
  const target = schema.resolve()

  if (target.type === 'object' || target.type === 'union' || target.type === 'intersection') {
    return schema
  }

  const copy = target.clone()

  if ('readOnly' in copy) {
    copy.readOnly = undefined
  }

  return copy
}

/**
 * An operation of the document: one method on one path, with its parameters,
 * request body and responses. It is the subject of an operation generator.
 *
 * - `parameters` has only the operation's own parameters. {@link toParams}
 *   adds those of its path item and resolves the references.
 * - When `security` is `undefined`, the security of the document applies. An
 *   empty array means that the operation needs none.
 */
export class OasOperation extends OasBase {
  /** Type identifier for OAS operation objects */
  oasType: 'operation' = 'operation'

  /** The API path for this operation */
  path: string
  /** The HTTP method for this operation */
  method: Method
  /** The parent path item containing this operation */
  pathItem: OasPathItem | undefined
  /** Unique identifier for the operation */
  operationId: string | undefined
  /** Brief summary of the operation */
  summary: Maybe<string>
  /** Tags for organizing operations in documentation */
  tags: readonly string[]
  /** Detailed description of the operation */
  description: Maybe<string>
  /** Parameters accepted by this operation */
  parameters: readonly (OasParameter | OasRef<'parameter'>)[]
  /** Request body specification for this operation */
  requestBody: OasRequestBody | OasRef<'requestBody'> | undefined
  /** Response specifications mapped by status code */
  responses: Record<string, OasResponse | OasRef<'response'>>
  /**
   * The operation's own security requirements, as written. `nothing` means
   * that the document's root `security` applies; `[]` means no security. Read
   * {@link OasOperation.toEffectiveSecurity} for the requirements that apply.
   */
  security: Maybe<OasSecurityRequirement[]>
  /** Whether this operation is deprecated */
  deprecated: boolean | undefined
  /** External documentation for this operation */
  externalDocs: OasExternalDocs | undefined
  /** OpenAPI specification extensions */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * The operation's own servers, as written. `nothing` means that the path
   * item's servers apply, or else the document's. Read
   * {@link OasOperation.toEffectiveServers} for the servers that apply.
   */
  servers: Maybe<OasServer[]>
  #document: OasDocument | undefined
  /**
   * Creates a new OasOperation instance from operation field data.
   *
   * @param fields - Operation field data from OpenAPI specification
   */
  constructor(fields: OperationFields, context?: ParseContextType) {
    super(context)
    this.path = fields.path
    this.method = fields.method
    this.pathItem = fields.pathItem
    this.#document = fields.document
    this.operationId = fields.operationId
    this.summary = fields.summary
    this.tags = fields.tags ?? emptyArray
    this.description = fields.description
    this.parameters = fields.parameters ?? emptyArray
    this.requestBody = fields.requestBody
    this.responses = fields.responses
    this.security = fields.security
    this.deprecated = fields.deprecated
    this.externalDocs = fields.externalDocs
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.servers = fields.servers
  }

  /**
   * Returns the successful response definition for this operation.
   *
   * Looks for the lowest numbered 2xx response code and returns its response definition.
   *
   * @returns Success response object or undefined if none found
   */
  toSuccessResponse(): OasResponse | OasRef<'response'> | undefined {
    const successCode = this.toSuccessResponseCode()

    return successCode ? this.responses[successCode] : undefined
  }

  /**
   * The ref of the schema of the success response, for a generator to
   * build from with `map`. `nothing` when the operation has no success
   * response, or that response has no schema for the media type.
   *
   * @param mediaType - As for `OasResponse.toSchema`.
   */
  toSuccessSchema(mediaType?: string): Maybe<OasRef<'schema'>> {
    return Maybe.fromUndefined(this.toSuccessResponse()).map(response =>
      Maybe.fromUndefined(response.resolve().toSchema(mediaType))
    )
  }

  /**
   * The ref of the schema of the request body, for a generator to build
   * from with `map`. `nothing` when the operation has no body, or the body
   * has no schema for the media type.
   *
   * @param mediaType - As for {@link toRequestBody}.
   */
  toRequestBodySchema(mediaType?: string): Maybe<OasRef<'schema'>> {
    return Maybe.fromUndefined(this.toRequestBody(({ schema }) => schema, mediaType))
  }

  /**
   * Returns the HTTP status code for the primary success response.
   *
   * Finds the lowest numbered 2xx status code in the responses.
   *
   * @returns Success status code as string or undefined if none found
   */
  toSuccessResponseCode(): string | undefined {
    return toPrimaryResponseCode(this.responses)
  }

  /**
   * Maps the request body schema to a custom value using the provided mapping function.
   *
   * @param map - Function to transform the request body schema and metadata
   * @param mediaType - Media type to extract schema from, an exact lookup. Omitted: the media type `OasRequestBody.toJsonContent` picks.
   * @returns Mapped value or undefined if no request body schema found
   */
  toRequestBody<V>(
    map: ({ schema, requestBody }: ToRequestBodyMapArgs) => V,
    mediaType?: string
  ): V | undefined {
    const requestBody = this.requestBody?.resolve()

    if (!requestBody) {
      return undefined
    }

    const chosen =
      mediaType === undefined
        ? requestBody.toJsonContent()
        : { mediaType, contentType: mediaType, schema: requestBody.toSchema(mediaType) }

    return chosen?.schema
      ? map({
          schema: chosen.schema,
          requestBody,
          mediaType: chosen.mediaType,
          contentType: chosen.contentType
        })
      : undefined
  }

  /**
   * Navigate into this operation's response or request body schema along an
   * {@link SchemaPath}. The first segment selects the entry point —
   * `'SuccessResponse'` (the 2xx response body schema) or `'RequestBody'` (the
   * request body schema) — and the rest descend through object properties,
   * array `items`, and union members, resolving `$ref`s on the way. See
   * {@link traverseSchema}.
   *
   * @param path - Schema path; `path[0]` must be `'SuccessResponse'` or `'RequestBody'`.
   * @param mediaType - Media type the body schema is read from, an exact lookup. Omitted: the JSON media type (`application/json`, else the first JSON-like type, else `*\/*`).
   * @returns The schema at the path (may be an unresolved `$ref`).
   * @throws Error on an unknown root, a missing response/request body, or a non-navigable segment.
   */
  traverse(path: SchemaPath, mediaType?: string): OasSchema | OasRef<'schema'> {
    const [root, ...rest] = path

    let rootSchema: OasFlatSchema | OasRef<'schema'> | undefined
    switch (root) {
      case 'SuccessResponse':
        rootSchema = this.toSuccessResponse()?.resolve().toSchema(mediaType)
        break
      case 'RequestBody':
        rootSchema = this.toRequestBody(({ schema }) => schema, mediaType)
        break
      default:
        throw new Error(
          `Operation schema path must start with "SuccessResponse" or "RequestBody", got "${root}"`
        )
    }

    if (!rootSchema) {
      const label = root === 'SuccessResponse' ? 'success response' : 'request body'
      const mediaTypeLabel =
        mediaType === undefined ? 'a JSON media type' : `media type "${mediaType}"`
      throw new Error(
        `Operation "${this.method} ${this.path}" has no ${label} schema for ${mediaTypeLabel}`
      )
    }

    return traverseSchema(rootSchema, rest)
  }

  /**
   * The parameters that apply to this operation, as OpenAPI defines them: the
   * path item's parameters apply to each of its operations, and an operation's
   * own parameter with the same name and location replaces the path item's.
   * The path item's come first.
   *
   * References stay references, so a caller can resolve each one on its own.
   * A reference that names nothing (kept when `parse.danglingRefs` lists
   * `parameter`) keeps its place, and resolving it throws `DanglingRefError`.
   * {@link OasOperation.toParams} resolves them all.
   *
   * @returns the parameters, path item's first
   */
  toEffectiveParameters(): (OasParameter | OasRef<'parameter'>)[] {
    return toEffectiveParameters({ own: this.parameters, shared: this.pathItem?.parameters })
  }

  /**
   * The security requirements that apply to this operation, as OpenAPI
   * defines them: the operation's own `security` when it sets one, else the
   * document's root `security`. An empty array means that no security
   * applies, which is also what an operation built without its document
   * gives when it sets no `security`.
   *
   * @returns the requirements that apply; any one of them is enough
   */
  toEffectiveSecurity(): OasSecurityRequirement[] {
    return this.security.valueOr(this.#document?.security ?? [])
  }

  /**
   * The servers that apply to this operation, as OpenAPI defines them: the
   * operation's own `servers` when it sets them, else the path item's, else
   * the document's root `servers`. An empty array means that no server is
   * given, so the paths are relative to the host that serves the document.
   *
   * @returns the servers that apply
   */
  toEffectiveServers(): OasServer[] {
    return this.servers.or(this.pathItem?.servers ?? nothing).valueOr(this.#document?.servers ?? [])
  }

  /**
   * Resolve all parameters and optionally filter by location: the resolved
   * {@link OasOperation.toEffectiveParameters}.
   *
   * @param filter - only include parameters from specified locations
   * @returns
   * @throws {DanglingRefError} when a parameter is a reference that names nothing
   */
  toParams(filter?: OasParameterLocation[]): OasParameter[] {
    return this.toEffectiveParameters()
      .map(param => param.resolve())
      .filter(param => (filter?.length ? filter.includes(param.location) : true))
  }

  /**
   * Creates an OAS object representation of operation parameters.
   *
   * No property of it is `readOnly`: a parameter is always sent
   * ({@link toSentSchema}).
   *
   * @param filter - Optional array of parameter locations to include
   * @returns OAS object with parameter properties
   */
  toParametersObject(filter?: OasParameterLocation[]): OasObject {
    const parameters = this.toParams(filter)

    return parameters.reduce<OasObject>((acc, parameter) => {
      return acc.addProperty({
        name: parameter.name,
        schema: toSentSchema(parameter.toSchema()),
        required: parameter.required
      })
    }, OasObject.empty())
  }

  /**
   * Serializes the operation to a plain JavaScript object.
   *
   * @returns Plain object representation of the operation
   */
  toJSON(): object {
    return {
      tags: omitEmpty(this.tags),
      summary: omitNothing(this.summary),
      description: omitNothing(this.description),
      operationId: this.operationId,
      parameters: omitEmpty(this.parameters),
      requestBody: this.requestBody,
      responses: this.responses,
      security: omitNothing(this.security),
      deprecated: this.deprecated,
      ...this.extensionFields
    }
  }
}
