import type {
  InsertNormalizedModelArgs,
  InsertNormalizedModelOptions,
  InsertNormalizedModelReturn
} from '@/context/generateTypes.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type { ModelProjection, NormalizedModelProjection } from '@/dsl/model/types.ts'
import type { OasOperationProjection } from '@/dsl/operation/oas/types.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type { PeerInsertOptions } from '@/types/InsertOptions.ts'
import type { ProjectionOptionsRest } from '@/types/ProjectionOptions.ts'

/** The methods of a projection that insert a model into the projection's file. */
export interface ProjectionModelInserts {
  /**
   * Insert a related model and return its `Inserted` reference. The model's
   * name is imported into this projection's file when it is in another one.
   *
   * Pass `{ variant }` for a variant of the model other than `'main'`.
   * `{ options }` is required when the peer declares options and refused
   * when it does not.
   *
   * `{ noExport: true }` makes a definition that is not exported. Use it only
   * when the peer's export path is this projection's file and no other file
   * uses the definition: imports are added without a check for it. It has no
   * effect on a definition that exists already.
   */
  insertModel<
    V extends GeneratedValue,
    PeerEnrichmentType = undefined,
    PeerProjectionOptions = undefined
  >(
    projection: ModelProjection<V, PeerEnrichmentType, PeerProjectionOptions>,
    ref: RefParts,
    ...rest: ProjectionOptionsRest<PeerInsertOptions<PeerProjectionOptions>, PeerProjectionOptions>
  ): Inserted<V, PeerEnrichmentType>
  /**
   * Insert a schema that can be a `$ref` or an inline schema, such as a
   * request body. A `$ref` inserts its model. An inline schema becomes a
   * definition named `fallbackName` in this projection's file.
   *
   * `{ variant }` and `{ options }` reach the `$ref` branch only. For an inline
   * schema, put what distinguishes it into `fallbackName`.
   *
   * `{ noExport: true }` reaches both branches, and makes a definition that is
   * not exported. Use it only when no other file uses the definition. For a
   * `$ref`, the peer's export path must also be this projection's file:
   * imports are added without a check for `noExport`. It has no effect on a
   * definition that exists already.
   */
  insertNormalizedModel<
    V extends GeneratedValue,
    Schema extends OasSchema | OasRef<'schema'> | OasVoid,
    PeerEnrichmentType = undefined,
    PeerProjectionOptions = undefined
  >(
    projection: NormalizedModelProjection<V, PeerEnrichmentType, PeerProjectionOptions>,
    { schema, fallbackName }: Omit<InsertNormalizedModelArgs<Schema>, 'destinationPath'>,
    ...rest: ProjectionOptionsRest<
      InsertNormalizedModelOptions<PeerProjectionOptions>,
      PeerProjectionOptions
    >
  ): InsertNormalizedModelReturn<V, Schema>
}

/** The method of a projection that inserts an operation into the projection's file. */
export interface ProjectionOperationInserts {
  /**
   * Insert a related operation and return its `Inserted` reference. The
   * operation's name is imported into this projection's file when it is in
   * another one.
   *
   * Pass `{ variant }` for a variant of the operation other than `'main'`.
   * `{ options }` is required when the peer declares options and refused
   * when it does not.
   *
   * `{ noExport: true }` makes a definition that is not exported. Use it only
   * when the peer's export path is this projection's file and no other file
   * uses the definition: imports are added without a check for it. It has no
   * effect on a definition that exists already.
   */
  insertOperation<
    V extends GeneratedValue,
    PeerEnrichmentType = undefined,
    PeerProjectionOptions = undefined
  >(
    projection: OasOperationProjection<V, PeerEnrichmentType, PeerProjectionOptions>,
    operation: OasOperation,
    ...rest: ProjectionOptionsRest<PeerInsertOptions<PeerProjectionOptions>, PeerProjectionOptions>
  ): Inserted<V, PeerEnrichmentType>
}
