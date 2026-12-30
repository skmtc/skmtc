import { nothing } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { toDescriptiveText } from '@/parse/descriptiveFields.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { OasServer } from '@/oas/server/Server.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { toOptionalServerVariablesV3 } from '../serverVariable/toServerVariableV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
export type ToServersV3Args = {
  servers: OpenAPIV3.ServerObject[]
  stackTrail: StackTrail
  context: ParseContextType
}

export const toServersV3 = ({ servers, stackTrail, context }: ToServersV3Args): OasServer[] => {
  if (!Array.isArray(servers)) {
    context.logIssueNoKey({
      level: 'error',
      stackTrail,
      parent: servers,
      message: '"servers" must be an array; left out',
      type: 'INVALID_OPERATION'
    })

    return []
  }

  return servers.flatMap((server, index) => {
    const parsed = tryParseAt({
      stackTrail,
      key: `${index}`,
      context,
      type: 'INVALID_OPERATION',
      parent: servers,
      fn: st => {
        if (typeof server?.url !== 'string') {
          throw new Error(
            `Expected a Server Object with a string url, got: ${JSON.stringify(server)}`
          )
        }

        return toServerV3({ server, stackTrail: st, context })
      }
    })

    return parsed ? [parsed] : []
  })
}

export type ToOptionalServersV3Args = {
  servers: OpenAPIV3.ServerObject[] | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toOptionalServersV3 = ({
  servers,
  stackTrail,
  context
}: ToOptionalServersV3Args): OasServer[] | undefined => {
  if (servers === undefined || servers === null) {
    return undefined
  }

  return toServersV3({ servers, stackTrail, context })
}

export type ToServerV3Args = {
  server: OpenAPIV3.ServerObject
  stackTrail: StackTrail
  context: ParseContextType
}

export const toServerV3 = ({ server, stackTrail, context }: ToServerV3Args): OasServer => {
  const { description, url, variables, ...skipped } = server

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: server,
    context,
    stackTrail,
    parentType: 'server'
  })

  return new OasServer({
    description: toProse(toDescriptiveText({ key: 'description', value: description, stackTrail, context })),
    name: nothing,
    url,
    variables: stackTrail.trace('variables', st =>
      toOptionalServerVariablesV3({ serverVariables: variables, stackTrail: st, context })
    ),
    extensionFields
  })
}
