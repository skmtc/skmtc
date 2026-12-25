/**
 * The component schemas of a document, as pass 1 keeps them. Internal:
 * `mod.ts` does not list this file.
 */
import { nothing } from '@/dsl/Nothing.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
import { isPlannedParse } from '@/oas/document/documentSource.ts'
import { setOwn } from '@/helpers/ownKeys.ts'

/**
 * What stands for a parsed component schema in a run that gives files
 * early. The ref checks of pass 1 read only that it is a schema and not a
 * `$ref`. Before the file plan is built, the record of schemas built on read
 * (`BuiltOnRead.start`) replaces it, so no projection static or generator
 * reads it.
 */
export const parsedSchemaMark: OasUnknown = new OasUnknown({ title: nothing, description: nothing, example: nothing })

type ToSchemaArgs = {
  schema: OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject
  stackTrail: StackTrail
  context: ParseContextType
}

type ToComponentSchemasArgs = {
  schemas: Record<string, OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject> | undefined
  stackTrail: StackTrail
  context: ParseContextType
  /** The dialect's schema parser. */
  toSchema: (args: ToSchemaArgs) => OasSchema | OasRef<'schema'>
}

/**
 * Parses each component schema, as `toSchemasV3` does. In a run that gives
 * files early, each parsed schema goes as soon as it is parsed, and
 * {@link parsedSchemaMark} takes its place. A schema that is a `$ref` is
 * kept, because the ref checks follow it.
 */
export const toComponentSchemas = ({
  schemas,
  stackTrail,
  context,
  toSchema
}: ToComponentSchemasArgs): Record<string, OasSchema | OasRef<'schema'>> | undefined => {
  if (!schemas) {
    return undefined
  }

  const letsGo = isPlannedParse(context)
  const output: Record<string, OasSchema | OasRef<'schema'>> = {}

  for (const [key, schema] of Object.entries(schemas)) {
    const value = tryParseAt({
      stackTrail,
      key,
      context,
      type: 'INVALID_SCHEMA',
      parent: schema,
      fn: schemaTrail => toSchema({ schema, stackTrail: schemaTrail, context })
    })

    if (value !== undefined) {
      setOwn(output, key, letsGo && !value.isRef() ? parsedSchemaMark : value)
    }
  }

  return output
}
