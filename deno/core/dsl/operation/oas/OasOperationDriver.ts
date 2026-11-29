import type { OasOperationProjection } from './types.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import type { FileBase } from '@/dsl/FileBase.ts'
import {
  ensureFile,
  findDefinitionAt,
  toImportDestination,
  toImportFile
} from '@/dsl/driverFiles.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { type IdentifierPath, toIndexPathText } from '@/dsl/Index.ts'
import type { GeneratedDefinition } from '@/dsl/GeneratedValue.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { GenerateContextType, InsertOasOperationArgs } from '@/context/generateTypes.ts'
import invariant from 'tiny-invariant'
import { toOasOperationGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { readProjectionOptions, toValueOptions } from '@/types/ProjectionOptions.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'

/**
 * The `insertOperation` call plus the context. The Driver defaults
 * `variant` to `'main'` and `noExport` to `false`, and reads the caller's
 * options once for the identity statics and the constructor.
 */
type CreateOperationArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions> & {
  context: GenerateContextType
}

type ApplyArgs = {
  destinationPath?: string
}

type GetDefinitionArgs = {
  identifier: IdentifierBase
  exportPath: WorkspacePath
}

/**
 * Driver for the OAS operation insertion lifecycle.
 *
 * Resolves the projection's identifier and export path, looks up an
 * existing `Definition` in the target file, instantiates the projection
 * (constructing its value) when no cache hit exists, registers the new
 * definition, and stitches an import into `destinationPath` if it differs
 * from the projection's `exportPath`.
 */
export class OasOperationDriver<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> {
  context: GenerateContextType
  projection: OasOperationProjection<V, EnrichmentType, ProjectionOptions>
  operation: OasOperation
  settings: ContentSettings<EnrichmentType>
  destinationPath?: string
  definition: GeneratedDefinition<V>
  noExport: boolean
  variant: string
  /** The caller's options, as passed to `insertOperation`. */
  options: ProjectionOptions
  /**
   * The Index this projection's own definition goes inside, when it
   * declared one — the identifiers that lead to it from the file's Index.
   */
  #into: IdentifierPath | undefined

  constructor(args: CreateOperationArgs<V, EnrichmentType, ProjectionOptions>) {
    const {
      context,
      projection,
      operation,
      destinationPath,
      noExport = false,
      variant = DEFAULT_VARIANT
    } = args

    this.context = context
    this.projection = projection
    this.operation = operation
    this.destinationPath = destinationPath
    this.noExport = noExport
    this.variant = variant
    this.options = readProjectionOptions<ProjectionOptions>(args)

    assertPeerVariantExists({
      context,
      generatorId: projection.id,
      operation,
      variant
    })

    assertPeerSupported({ context, projection, operation, variant })

    // A definition's Index is declared on the projection, like its name and
    // its file are. The Index is inserted the same way anything else is —
    // its own run of this Driver, with its own identity, cache probe and
    // integrity check — so nothing about placing a definition is written
    // twice, and an Index inside an Index is the same step again. Resolved
    // before the definition's settings, which take its file and path.
    const index = projection.toIndex?.({
      operation,
      enrichments: projection.toEnrichments({ operation, context, variant }),
      variant,
      options: this.options
    })

    const insertedIndex = index
      ? this.context.insertOperation({ projection: index, operation, variant })
      : undefined

    this.#into = insertedIndex
      ? [...(insertedIndex.settings.indexPath ?? []), insertedIndex.settings.identifier]
      : undefined

    this.settings = this.context.toOperationContentSettings({
      operation,
      projection,
      variant,
      options: this.options,
      // Same reason as the register/findDefinition spreads: a projection with
      // no Index is asked for its settings exactly as it always was.
      ...(insertedIndex !== undefined
        ? { exportPath: insertedIndex.settings.exportPath, indexPath: this.#into }
        : {})
    })

    this.definition = this.apply({ destinationPath })
  }

  private apply({ destinationPath }: ApplyArgs = {}): GeneratedDefinition<V> {
    const { identifier, exportPath } = this.settings

    // The file an import has to be stitched into, or `undefined` when there
    // is none to stitch — no destination, or the projection's own file.
    const importInto = toImportDestination({ context: this.context, exportPath, destinationPath })

    // A definition inside an Index below the file has no module-level name,
    // and only the generator that owns the Index reads below the file — so
    // only file-level definitions are imported. What a caller in another
    // file wants is the Index's root definition, which it can insert itself.
    // Only the cross-file case is refused: a definition inserted into the
    // file its Index already lives in stitches no import and needs no name.
    invariant(
      !(this.#into !== undefined && importInto !== undefined),
      () =>
        `'${identifier.name}' is declared inside '${toIndexPathText(this.#into ?? [])}', so it cannot be ` +
        `imported into '${destinationPath}'. Insert '${this.#into?.[0]?.name}', the definition of its Index at the file level, instead.`
    )

    const definition = this.getDefinition({ identifier, exportPath })

    if (importInto !== undefined) {
      // Cross-file import of the peer's identifier from its export path.
      // The language builds the import object (`toImport`) and creates the
      // destination file on first write (caller-side); the engine stores
      // via the pure-data `context.register`. The import lands in the
      // caller's file (`destinationPath`); `insertOperation` only composes
      // same-language generators, so the peer's `lang` is the caller's.
      this.context.register({
        imports: [this.projection.lang.toImport({ identifier, module: exportPath })],
        destinationPath: toImportFile({
          context: this.context,
          lang: this.projection.lang,
          destination: importInto
        }).path
      })
    }

    return definition
  }

  /**
   * Ensure the file at `path` exists, creating it on first write through
   * the projection's language — the static read off the projection class
   * at the use site, never persisted (works pre-construction on the
   * cache-hit path). Returns the file.
   */
  private ensureFile(path: WorkspacePath): FileBase {
    return ensureFile({ context: this.context, lang: this.projection.lang, path })
  }

  private getDefinition({ identifier, exportPath }: GetDefinitionArgs): DefinitionBase<V> {
    // A definition's place is its Index, resolved (and created, on the first
    // definition) before the definition itself — `register` stores, it never
    // builds a declaration, exactly as it never builds a file.
    const into = this.#into

    // Spread rather than always-pass: a non-member's call shape is exactly
    // what it was, so nothing downstream sees a key it never had.
    const cachedDefinition = findDefinitionAt({
      context: this.context,
      name: identifier.name,
      exportPath,
      ...(into !== undefined ? { into } : {})
    })

    if (this.affirmDefinition<V>(cachedDefinition, exportPath)) {
      return cachedDefinition
    }

    const value = new this.projection({
      context: this.context,
      operation: this.operation,
      settings: this.settings,
      options: this.options
    })

    const definition = this.projection.lang.toDefinition({
      context: this.context,
      identifier,
      value,
      noExport: this.noExport
    })

    this.ensureFile(exportPath)
    this.context.register({
      definitions: [definition],
      destinationPath: exportPath,
      ...(into !== undefined ? { into } : {})
    })

    return definition
  }

  private affirmDefinition<V extends GeneratedValue>(
    definition: DefinitionBase | undefined,
    exportPath: WorkspacePath
  ): definition is DefinitionBase<V> {
    if (!definition) {
      return false
    }

    // The projection knows how its own key is made — a subject's projection
    // keys on its subject, an Index on its file and path. A
    // hand-rolled projection that declares neither is keyed on its subject.
    const currentKey =
      this.projection.toGeneratorKey?.({ operation: this.operation, settings: this.settings }) ??
      toOasOperationGeneratorKey({
        generatorId: this.projection.id,
        operation: this.operation,
        variant: this.settings.variant
      })

    if (currentKey !== definition.generatorKey) {
      throw new Error(
        `Registered definition mismatch: '${definition.identifier.name}' in file '${exportPath}'. Cached key '${definition.generatorKey}' does not match new key '${currentKey}'`
      )
    }

    if (!(definition.value instanceof this.projection)) {
      return false
    }

    // Options are identity, like the variant, but cannot ride the key: a hit
    // is checked against the options its value was built with.
    const cachedOptions = toValueOptions(definition.value)

    if (!isDeepEqual(cachedOptions, this.options)) {
      throw new Error(
        `Registered definition mismatch: '${definition.identifier.name}' in file '${exportPath}'. Cached options ${JSON.stringify(cachedOptions)} do not match new options ${JSON.stringify(this.options)}. Fold options into toIdentifierName.`
      )
    }

    return true
  }
}

type AssertPeerVariantExistsArgs = {
  context: GenerateContextType
  generatorId: string
  operation: OasOperation
  variant: string
}

/**
 * Guard the peer-variant-mismatch invariant.
 *
 * `'main'` is the universally-safe variant — it's guaranteed to be
 * present on every peer (the engine fills it when no enrichments are
 * configured, and the missing-`'main'` check throws when other
 * variants exist without it). So calls with `variant === 'main'`
 * always succeed regardless of the peer's enrichment shape.
 *
 * For any other variant, the peer's enrichment block at
 * `[generatorId][path][method]` must explicitly declare that variant
 * key. The Driver throws here — loud at the call site — rather than
 * letting silently-wrong output reach the consumer.
 */
const assertPeerVariantExists = ({
  context,
  generatorId,
  operation,
  variant
}: AssertPeerVariantExistsArgs): void => {
  if (variant === DEFAULT_VARIANT) {
    return
  }

  const opEnrichments: unknown = context.readEnrichment([
    generatorId,
    operation.path,
    operation.method
  ])

  const operationLabel = `${operation.method.toUpperCase()} ${operation.path}`

  if (opEnrichments === null || opEnrichments === undefined) {
    throw new Error(
      `[${generatorId}] Cannot insert variant '${variant}' for '${operationLabel}' — ` +
        `peer has no enrichments configured. Only '${DEFAULT_VARIANT}' is permitted.`
    )
  }

  if (typeof opEnrichments !== 'object' || Array.isArray(opEnrichments)) {
    throw new Error(
      `[${generatorId}] Cannot insert variant '${variant}' for '${operationLabel}' — ` +
        `peer enrichment is not a variant record.`
    )
  }

  if (!(variant in opEnrichments)) {
    const available = Object.keys(opEnrichments).join(', ')
    throw new Error(
      `[${generatorId}] Cannot insert variant '${variant}' for '${operationLabel}'. ` +
        `Available variants: ${available}.`
    )
  }
}

type AssertPeerSupportedArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  context: GenerateContextType
  projection: OasOperationProjection<V, EnrichmentType, ProjectionOptions>
  operation: OasOperation
  variant: string
}

/**
 * Guard the peer-capability invariant.
 *
 * `insertOperation` materialises a peer's Definition regardless of the
 * peer's `skip` / `include` configuration — dependency edges are
 * intentionally filter-blind. Capability is different: a peer's
 * `isSupported` declares which operations it can serve *at all* (a
 * table generator cannot render an operation with no list response,
 * for example). Handing a peer an operation it has declared
 * unsupported would build a broken Definition or crash inside the
 * peer's constructor.
 *
 * The Driver throws here instead. The throw unwinds into
 * `GenerateContext`'s per-item `try/catch`, so the *calling*
 * generator's item is recorded as `error` and the run continues —
 * loud, isolated failure rather than silent broken output.
 *
 * A peer that exposes no static `isSupported` is treated as
 * supporting every operation: `toOasOperationProjectionBase` defaults
 * it to `() => true`, and a hand-rolled projection may omit it.
 */
const assertPeerSupported = <
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>({
  context,
  projection,
  operation,
  variant
}: AssertPeerSupportedArgs<V, EnrichmentType, ProjectionOptions>): void => {
  const isSupported = projection.isSupported ?? (() => true)

  if (!isSupported({ operation, context, variant })) {
    const operationLabel = `${operation.method.toUpperCase()} ${operation.path}`
    throw new Error(
      `[${projection.id}] Cannot insert '${operationLabel}' — peer generator ` +
        `does not support this operation (isSupported returned false).`
    )
  }
}
