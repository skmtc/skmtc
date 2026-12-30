import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { OasExternalDocs } from '@/oas/externalDocs/ExternalDocs.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { toValidExternalDocs } from '@/parse/descriptiveFields.ts'

export type ToExternalDocsArgs = {
  externalDocs: OpenAPIV3.ExternalDocumentationObject | undefined
  /** Trail that ends in the `externalDocs` key. */
  stackTrail: StackTrail
  context: ParseContextType
}

/** An invalid `externalDocs` is left out with a warning; its parent is kept. */
export const toExternalDocs = ({
  externalDocs,
  stackTrail,
  context
}: ToExternalDocsArgs): Maybe<OasExternalDocs> => {
  if (externalDocs === undefined) {
    return nothing
  }

  const valid = toValidExternalDocs({ externalDocs, stackTrail, context })

  if (!valid) {
    return nothing
  }

  return new Present(
    new OasExternalDocs({
      url: valid.url,
      description: toProse(valid.description)
    })
  )
}
