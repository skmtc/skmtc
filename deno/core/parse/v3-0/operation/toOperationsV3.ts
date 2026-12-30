import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { Method } from '@/types/Method.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toRequestBodyV3 } from '../requestBody/toRequestBodiesV3.ts'
import { toResponsesV3 } from '../response/toResponseV3.ts'
import { toParameterListV3 } from '../parameter/toParameterV3.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { toPathItemV3 } from '../pathItem/toPathItemV3.ts'
import type { OasPathItem } from '@/oas/pathItem/PathItem.ts'
import { toPathItemMethod } from '@/parse/v3-0/methods.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { toSecurityRequirementsV3 } from '../securityRequirement/toSecurityRequirement.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import { toExternalDocs } from '../externalDocs/toExternalDocs.ts'
import { toOptionalServersV3 } from '../server/toServerV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { toOperationTags, toDescriptiveText } from '@/parse/descriptiveFields.ts'
import { isDroppedByPathParameter } from '@/parse/pathParameters.ts'
import { toPassOneOperations } from '@/parse/toPassOneOperations.ts'

type OperationInfo = {
  method: Method
  path: string
  pathItem: Maybe<OasPathItem>
}

export type ToOperationV3Args = {
  operation: OpenAPIV3.OperationObject
  operationInfo: OperationInfo
  stackTrail: StackTrail
  context: ParseContextType
}

type MethodObjects = {
  rest: OpenAPIV3.PathItemObject
  methodObject: Partial<Record<Method, OpenAPIV3.OperationObject>>
}

export const toOperationV3 = ({
  operation,
  operationInfo,
  stackTrail,
  context
}: ToOperationV3Args): OasOperation => {
  const { method, path, pathItem } = operationInfo

  const {
    operationId,
    tags,
    summary,
    description,
    parameters,
    requestBody,
    responses,
    deprecated,
    security,
    externalDocs,
    servers,
    // Callbacks are a deliberate non-goal (no out-of-band callback codegen).
    // Pull it out so it is dropped silently instead of warned as an
    // unexpected property on every operation that declares one.
    callbacks: _callbacks,
    ...skipped
  } = operation

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: operation,
    context,
    stackTrail,
    parentType: 'operation'
  })

  const parsedParameters = stackTrail.trace('parameters', st =>
    toParameterListV3({ parameters, stackTrail: st, context })
  )
  const parsedRequestBody = stackTrail.trace('requestBody', st =>
    toRequestBodyV3({ requestBody, stackTrail: st, context })
  )
  const parsedResponses = stackTrail.trace('responses', st =>
    toResponsesV3({ responses, stackTrail: st, context })
  )
  const parsedSecurity = stackTrail.trace('security', st =>
    toSecurityRequirementsV3({ security, stackTrail: st, context })
  )
  const parsedExternalDocs = stackTrail.trace('externalDocs', st =>
    toExternalDocs({ externalDocs, stackTrail: st, context })
  )
  const parsedTags = stackTrail.trace('tags', st =>
    toOperationTags({ tags, stackTrail: st, context })
  )
  const parsedServers = stackTrail.trace('servers', st =>
    toOptionalServersV3({ servers, stackTrail: st, context })
  )

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasOperation(
        {
          pathItem,
          document: context.oasDocument,
          path,
          method,
          operationId: Maybe.fromUndefined(operationId),
          summary: toProse(toDescriptiveText({ key: 'summary', value: summary, stackTrail, context })),
          tags: parsedTags,
          description: toProse(toDescriptiveText({
            key: 'description',
            value: description,
            stackTrail,
            context
          })),
          parameters: parsedParameters,
          requestBody: Maybe.fromUndefined(parsedRequestBody),
          responses: parsedResponses,
          deprecated,
          security: Maybe.fromUndefined(parsedSecurity),
          externalDocs: parsedExternalDocs,
          servers: Maybe.fromUndefined(parsedServers),
          extensionFields
        },
        context
      )
  )
}

export type ToOperationsV3Args = {
  // OpenAPI 3.0 requires `paths`, but documents leave it out, for example a
  // webhook sliced out of a 3.0 document. Read a missing one as no operations.
  paths: OpenAPIV3.PathsObject | null | undefined
  /** Trail that ends in the `paths` key. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * The operations of the document's `paths`. A missing or `null` `paths` logs
 * one `MISSING_PATHS` warning and gives no operations. The 3.1 and 3.2
 * parsers do not warn, because `paths` is optional there.
 */
export const toOperationsV3 = ({
  paths,
  stackTrail,
  context
}: ToOperationsV3Args): OasOperation[] => {
  if (paths === undefined || paths === null) {
    context.logIssueNoKey({
      stackTrail,
      parent: paths,
      level: 'warning',
      type: 'MISSING_PATHS',
      message: 'Document has no paths object; read as no operations'
    })

    return []
  }

  return Object.entries(paths).flatMap(([path, pathItem]) =>
    stackTrail.trace(path, pathStack =>
      pathItem ? toPassOneOperations(toPathOperationsV3({ path, pathItem, stackTrail: pathStack, context }), context) : []
    )
  )
}

export type ToPathOperationsV3Args = {
  path: string
  pathItem: OpenAPIV3.PathItemObject
  /** The trail of the path item, with `path` already pushed. */
  stackTrail: StackTrail
  context: ParseContextType
  /** Parses only the operation at this method. */
  method?: Method
}

/**
 * The operations of the path item at `path`. They share one parsed path
 * item. With `method`, only the operation at that method is parsed.
 */
export const toPathOperationsV3 = ({
  path,
  pathItem,
  stackTrail: pathStack,
  context,
  method: only
}: ToPathOperationsV3Args): OasOperation[] => {
  const cleaned = Object.entries(pathItem).reduce<MethodObjects>(
    ({ rest, methodObject }, [key, operation]) => {
      const method = toPathItemMethod(key)

      if (method) {
        const { [method]: _deleted, ...remaining } = rest

        return {
          rest: remaining,
          methodObject: {
            ...methodObject,
            [method]: operation
          }
        }
      }

      return { rest, methodObject }
    },
    {
      rest: pathItem,
      methodObject: {}
    }
  )

  const pathItemResult = !isEmpty(cleaned.rest)
    ? toPathItemV3({ pathItem: cleaned.rest, stackTrail: pathStack, context })
    : undefined
  const pathItemObject = Maybe.fromUndefined(pathItemResult?.pathItem)
  const brokenParameters = pathItemResult?.brokenParameters ?? []

  return Object.entries(cleaned.methodObject)
    .filter(([method]) => only === undefined || method === only)
    .map(([method, operation]) => {
      // Use `pathStack` (the trail with `path` already pushed),
      // not the outer `stackTrail` — otherwise downstream traces
      // record paths:<method>:... and lose the actual path
      // segment, which breaks `OasDocument.removeItem` and the
      // dependency-ref invalidation it backs.
      return pathStack.trace(method, st => {
        if (!operation) {
          return
        }

        if (isDroppedByPathParameter({ brokenParameters, operation, stackTrail: st, context })) {
          return undefined
        }

        try {
          return toOperationV3({
            operation,
            operationInfo: {
              method: method as Method,
              path,
              pathItem: pathItemObject
            },
            stackTrail: st,
            context
          })
        } catch (error) {
          const normalized = error instanceof Error ? error : new Error(String(error))
          context.logIssueNoKey({
            parent: operation,
            level: 'error',
            message: normalized.message,
            cause: normalized,
            stackTrail: st,
            type: 'INVALID_OPERATION'
          })

          return undefined
        }
      })
    })
    .filter((item): item is OasOperation => Boolean(item))
}
