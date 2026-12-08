import { capitalize, decapitalize, type OasOperation, toEndpointName, withVariant } from '@skmtc/core'
import { sanitizeIdentifier, toTsOasOperationProjectionBase } from '@skmtc/lang-typescript'
import denoJson from '../deno.json' with { type: 'json' }
import type { EnrichmentSchema } from './enrichments.ts'

/** The folder the whole SDK is written to. A clone that writes elsewhere changes this one constant. */
export const SDK_ROOT = '@/sdk'

/** The base file the generated code imports. It is not generated: the project holds it. */
export const LIB_REQUEST = `${SDK_ROOT}/lib/request.ts`

/** The generated file that holds `api`: the base URL, and the auth schemes with their environment variables. */
export const API_FILE = `${SDK_ROOT}/api.generated.ts`

/** The variable in {@link API_FILE}. */
export const API_NAME = 'api'

/** The name of the argument that every generated function reads its values from. */
export const ARGS = 'args'

/**
 * The properties of `args`. Each kind of value has its own, so a query
 * parameter called `id` or `body` does not replace the path parameter `id`
 * or the body.
 */
export const PATH_ARGS = 'path'
export const QUERY_ARGS = 'query'
export const HEADER_ARGS = 'headers'
export const BODY_ARG = 'body'

/** Arguments for {@link toFunctionName}. */
type ToFunctionNameArgs = {
  operation: OasOperation
  variant: string
}

/** The function that sends an operation's request, named from method and path: `createApiAccountsAccountIdD1Database`. */
const toFunctionName = ({ operation, variant }: ToFunctionNameArgs): string =>
  sanitizeIdentifier(withVariant(decapitalize(toEndpointName(operation)), variant))

/** The file of an operation: its request function, its sending function, and the types and schemas of both. */
const toFile = (functionName: string): string => `${SDK_ROOT}/${functionName}.ts`

/** The type of a request function's argument, from that function's name: `CreateApiAccountsAccountIdD1DatabaseRequestArgs`. */
export const toArgsName = (requestName: string): string => `${capitalize(requestName)}Args`

/** The schema of a response, from the name of the function that reads it: `getApiAccountsAccountIdD1DatabaseResponse`. */
export const toResponseName = (functionName: string): string => `${functionName}Response`

/** The base of the function that sends an operation's request and reads its response. */
export const SdkCallBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ operation, variant }): string {
    return toFunctionName({ operation, variant })
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ operation, variant }): string {
    return toFile(toFunctionName({ operation, variant }))
  },
})

/** The base of the function that returns an operation's request, not sent. It is in the file of the sending function. */
export const SdkRequestBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ operation, variant }): string {
    return `${toFunctionName({ operation, variant })}Request`
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ operation, variant }): string {
    return toFile(toFunctionName({ operation, variant }))
  },
})

/** A name in upper snake case, for an environment variable: `Fixture API` gives `FIXTURE_API`. */
export const toConstantName = (text: string): string =>
  text
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    // A run of capitals before a word: `XMLDocument` gives `XML_DOCUMENT`.
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '')
    .join('_')
    .toUpperCase()
