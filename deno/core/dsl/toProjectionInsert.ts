import type {
  AnyInsertArgs,
  GenerateContextType,
  InsertModelArgs,
  InsertOasOperationArgs,
  InsertParamsArgs,
  InsertSchemaArgs,
  InsertedSchema,
  InsertWebhookArgs
} from '@/context/generateTypes.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type { ParamsProjectionInstance } from '@/dsl/toParamsProjectionBase.ts'

/** The schema form of `insert` on a projection: the definition goes into the file of the projection. */
export type ProjectionInsertSchemaArgs<
  Schema extends OasSchema | OasVoid,
  V extends GeneratedValue,
  EnrichmentType,
  ProjectionOptions
> = Omit<InsertSchemaArgs<Schema, V, EnrichmentType, ProjectionOptions>, 'destinationPath'>

/**
 * `insert` of a projection: `context.insert` for the file of the
 * projection. That file imports what the call inserts, and gets the
 * definition of a schema.
 */
export type ProjectionInsert = {
  <V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(args: InsertParamsArgs<V, Params>): Inserted<V, undefined>
  <V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <
    Schema extends OasSchema | OasVoid,
    V extends GeneratedValue = GeneratedValue,
    EnrichmentType = undefined,
    ProjectionOptions = undefined
  >(
    args: ProjectionInsertSchemaArgs<Schema, V, EnrichmentType, ProjectionOptions>
  ): InsertedSchema<Schema>
}

/** The arguments of any one form of {@link ProjectionInsert}. */
type AnyProjectionInsertArgs =
  | Exclude<AnyInsertArgs, InsertSchemaArgs<OasSchema | OasVoid, GeneratedValue, unknown, unknown>>
  | ProjectionInsertSchemaArgs<OasSchema | OasVoid, GeneratedValue, unknown, unknown>

/** What `insert` of a projection reads from the projection. */
type InsertOwner = {
  context: GenerateContextType
  settings: ContentSettings<unknown>
}

/** `insert` for the projection `owner`. A projection base has it as its `insert`. */
export const toProjectionInsert = (owner: InsertOwner): ProjectionInsert => {
  function insert<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(
    args: InsertParamsArgs<V, Params>
  ): Inserted<V, undefined>
  function insert<V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  function insert<V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  function insert<V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  function insert<
    Schema extends OasSchema | OasVoid,
    V extends GeneratedValue = GeneratedValue,
    EnrichmentType = undefined,
    ProjectionOptions = undefined
  >(args: ProjectionInsertSchemaArgs<Schema, V, EnrichmentType, ProjectionOptions>): InsertedSchema<Schema>
  // Each kind goes to the form of `context.insert` for it. The file is that of the projection, whatever the call has.
  function insert(args: AnyProjectionInsertArgs): unknown {
    const destinationPath = owner.settings.exportPath

    if ('operation' in args) {
      return owner.context.insert({ ...args, destinationPath })
    }

    if ('schema' in args) {
      return owner.context.insert({ ...args, destinationPath })
    }

    if ('ref' in args) {
      return owner.context.insert({ ...args, destinationPath })
    }

    if ('webhook' in args) {
      return owner.context.insert({ ...args, destinationPath })
    }

    return owner.context.insert({ ...args, destinationPath })
  }

  return insert
}
