import { toOptionalResponsesV3 } from '../response/toResponseV3.ts'
import { toComponentHeadersV3 } from '@/parse/v3-2/header/toHeadersV3.ts'
import { toLinksV3 } from '../link/toLinksV3.ts'
import { toSchemaV3 } from '@/parse/v3-2/schema/toSchemasV3.ts'
import { toComponentSchemas } from '@/parse/toComponentSchemas.ts'
import { toOptionalParametersV3 } from '../parameter/toParameterV3.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toExamplesV3 } from '../example/toExamplesV3.ts'
import { toRequestBodiesV3 } from '../requestBody/toRequestBodiesV3.ts'
import { OasComponents } from '@/oas/components/Components.ts'
import type { ComponentsFields } from '@/oas/components/Components.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { toSecuritySchemesV3 } from '../securitySchemes/toSecuritySchemes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

/** An OpenAPI 3.2 Components Object: the 3.0/3.1 maps plus `mediaTypes`. */
export type ComponentsObjectV32 = OpenAPIV3.ComponentsObject & {
  mediaTypes?: Record<string, unknown>
}

export type ToComponentsV3Args = {
  components: ComponentsObjectV32 | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toComponentsV3 = ({
  components,
  stackTrail,
  context
}: ToComponentsV3Args): OasComponents | undefined => {
  if (!components) {
    return undefined
  }

  // `mediaTypes` is resolved where it is referenced, inside
  // `toMediaTypeItemsV3`, so it is read here only to keep it off `skipped`.
  const {
    schemas,
    responses,
    parameters,
    examples,
    requestBodies,
    headers,
    securitySchemes,
    links,
    mediaTypes: _mediaTypes,
    ...skipped
  } = components

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: components,
    context,
    stackTrail,
    parentType: 'components'
  })

  const fields: ComponentsFields = {
    schemas: stackTrail.trace('schemas', st =>
      toComponentSchemas({ schemas, stackTrail: st, context, toSchema: toSchemaV3 })
    ),
    responses: stackTrail.trace('responses', st =>
      toOptionalResponsesV3({ responses, stackTrail: st, context })
    ),
    parameters: stackTrail.trace('parameters', st =>
      toOptionalParametersV3({ parameters, stackTrail: st, context })
    ),
    examples: toExamplesV3({
      examples,
      example: undefined,
      exampleKey: 'TEMP',
      stackTrail,
      context
    }),
    requestBodies: stackTrail.trace('requestBodies', st =>
      toRequestBodiesV3({ requestBodies, stackTrail: st, context })
    ),
    headers: stackTrail.trace('headers', st =>
      toComponentHeadersV3({ headers, stackTrail: st, context })
    ),
    securitySchemes: stackTrail.trace('securitySchemes', st =>
      toSecuritySchemesV3({ securitySchemes, stackTrail: st, context })
    ),
    links: stackTrail.trace('links', st => toLinksV3({ links, stackTrail: st, context })),
    extensionFields
  }

  return new OasComponents(fields)
}
