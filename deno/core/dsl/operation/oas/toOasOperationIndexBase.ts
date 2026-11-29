import type * as v from 'valibot'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { FindDefinitionsQuery } from '@/dsl/CodeFileBase.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { LangSnippetConstructor } from '@/dsl/Lang.ts'
import { toGeneratorId, toIndexGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GeneratorKey } from '@/dsl/GeneratorKeys.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { parseEnrichmentUmbrella } from '@/enrichments/parseEnrichmentUmbrella.ts'
import { matchDefinitions } from '@/dsl/CodeFileBase.ts'
import {
  type OasOperationPlacement,
  toPlacedExportPath
} from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import type {
  IsSupportedOasOperationArgs,
  ToGeneratorKeyArgs,
  ToOasOperationEnrichmentsArgs,
  ToOasOperationIdentifierNameArgs
} from '@/dsl/operation/oas/types.ts'

/**
 * Configuration for {@link toOasOperationIndexBase}.
 *
 * The identity half is an operation projection's: `toIdentifierName` and
 * `toExportPath` are pure functions of `(operation, enrichments, variant)`,
 * resolved before construction so the cache probe stays cheap. What differs
 * is that they are expected to be functions of what the operations share —
 * their tag, their file — so every operation that inserts into the Index
 * resolves to one declaration. Nothing enforces that; an identity that varies
 * per operation simply yields one Index per operation, visible in the output.
 *
 * Enrichments are read exactly as an operation projection's are, from the
 * operation inserting into the Index.
 */
export type OasOperationIndexBaseConfig<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType
> = {
  id: string
  /** Pure: the cache-key name, a function of what the operations share. */
  toIdentifierName: (args: ToOasOperationIdentifierNameArgs<EnrichmentType>) => string
  /** Runs only on cache-miss. Returns this language's identifier type. */
  toIdentifierType: (operation: OasOperation, context: GenerateContextType) => IdType
  /** The generator's composite `{ subject, generator, stack }` schema. */
  toEnrichmentSchema: () => v.GenericSchema<EnrichmentType>
  isSupported?: (args: IsSupportedOasOperationArgs) => boolean
  /**
   * The language's rule for which identifiers this Index holds — a Kotlin
   * class body takes `fun` and `val`, never a `typealias`. Absent, it holds
   * any. A definition it does not accept throws when it is added.
   */
  accepts?: (identifier: IdentifierBase) => boolean
} & OasOperationPlacement<EnrichmentType>

/**
 * Arguments every Index projection's constructor receives — the same shape
 * an operation projection gets, from the operation that reached the Index
 * first.
 */
export type OasOperationIndexConstructorArgs<EnrichmentType = undefined> = {
  context: GenerateContextType
  operation: OasOperation
  settings: ContentSettings<EnrichmentType>
}

/**
 * Build a base class for a declaration whose value is an {@link Index} — a
 * Kotlin class body, a C# class body — rather than one that is a subject's
 * artifact.
 *
 * Two things separate it from {@link import('./toOasOperationProjectionBase.ts').toOasOperationProjectionBase}:
 *
 * The value carries an {@link toIndexGeneratorKey} rather than the
 * operation's own. A subject-derived key is what makes many operations
 * resolving to one definition fail the integrity check on the second of
 * them; a key made of the Index's file and path is computed identically by
 * every subject, while still carrying the `generatorId` that stops another
 * generator claiming the declaration.
 *
 * And it holds the definitions and applies the Index rules, so the engine can
 * insert into it. The subclass renders them; where they sit in the
 * declaration, and at what indentation, is the language's business, not the
 * engine's.
 */
export const toOasOperationIndexBase = <
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType
>(
  base: LangSnippetConstructor,
  config: OasOperationIndexBaseConfig<EnrichmentType, IdType>
) => {
  return class extends base {
    static id = config.id
    static type = 'oasOperation' as const

    /**
     * Keyed on the Index's file and path, so every subject computes the same
     * key. Reads `id` through `this`, as the projection base does, so a
     * subclass that overrides `id` owns the Index under that id.
     */
    static toGeneratorKey({ settings }: ToGeneratorKeyArgs<EnrichmentType>): GeneratorKey {
      return toIndexGeneratorKey({
        generatorId: this.id,
        exportPath: settings.exportPath,
        path: [...(settings.indexPath ?? []), settings.identifier].map(identifier => identifier.name),
        variant: settings.variant ?? DEFAULT_VARIANT
      })
    }

    static toIdentifierName = config.toIdentifierName.bind(config)
    static toIdentifierType = config.toIdentifierType.bind(config)
    static toExportPath = toPlacedExportPath(config)
    static toIndex = config.toIndex?.bind(config)
    static isSupported = config.isSupported ?? (() => true)

    static toEnrichments = ({
      operation,
      context,
      variant
    }: ToOasOperationEnrichmentsArgs): EnrichmentType => {
      return parseEnrichmentUmbrella({
        context,
        generatorId: config.id,
        subjectSegments: [operation.path, operation.method, variant],
        schema: config.toEnrichmentSchema()
      })
    }

    settings: ContentSettings<EnrichmentType>
    /**
     * The definitions inserted into this Index, in arrival order — which is
     * the engine's sweep order, so it is stable across runs.
     */
    definitions: DefinitionBase[] = []

    constructor(args: OasOperationIndexConstructorArgs<EnrichmentType>) {
      super({
        context: args.context,
        generatorKey: new.target.toGeneratorKey({
          operation: args.operation,
          settings: args.settings
        })
      })

      // The operation is read here and not kept: an Index lives until its
      // file is released, and a kept operation would outlive the release of
      // the operation that made the Index.
      this.settings = args.settings
    }

    /**
     * {@link import('@/dsl/Index.ts').Index}
     *
     * Three rules, each a throw on a break: the Index holds only identifiers
     * its language accepts, only definitions of the generator that owns it,
     * and one definition per declaration key. Adding a definition again with
     * the same generator key does nothing, so every subject may add what it
     * needs without looking first.
     */
    addDefinition(definition: DefinitionBase): void {
      const { identifier, generatorKey } = definition
      const place = `'${identifier.name}' in '${this.settings.identifier.name}'`

      if (config.accepts && !config.accepts(identifier)) {
        throw new Error(`Index rule: ${place} — this Index does not hold that kind of declaration.`)
      }

      // The owner is the generator of the Index's own key, which the class
      // made with its `id`, so the check and the key cannot disagree.
      const owner = this.generatorKey === undefined ? undefined : toGeneratorId(this.generatorKey)
      const writer = generatorKey === undefined ? undefined : toGeneratorId(generatorKey)

      if (writer !== owner) {
        throw new Error(
          `Index rule: ${place} — the Index belongs to '${owner}', not '${writer ?? 'a definition without a generator key'}'.`
        )
      }

      const key = identifier.declarationKey()
      const existing = this.definitions.find(member => member.identifier.declarationKey() === key)

      if (existing === undefined) {
        this.definitions.push(definition)
        return
      }

      if (existing.generatorKey !== generatorKey) {
        throw new Error(
          `Index rule: ${place} — already added with key '${existing.generatorKey}', not '${generatorKey}'.`
        )
      }
    }

    /**
     * {@link import('@/dsl/Index.ts').Index}
     *
     * `name` only. A declaration's `type` is the language's, readable just
     * from its own identifier subclass, which core cannot name — so the
     * extractor here always answers `undefined` and a `type` filter would
     * silently match nothing. A language veneer that narrows the identifier
     * should override this to answer both, the way its file class does.
     */
    findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, () => undefined)
    }
  }
}
