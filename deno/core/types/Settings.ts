/**
 * @fileoverview SKMTC Core Settings and Configuration
 *
 * This module provides comprehensive configuration types and schemas for the SKMTC
 * code generation pipeline. It defines settings for generators, modules, packages,
 * and runtime behavior that control how OpenAPI documents are processed and what
 * artifacts are generated.
 *
 * ## Key Features
 *
 * - **Generator Configuration**: Settings for individual code generators
 * - **Module Management**: Package and module resolution configuration
 * - **Runtime Settings**: Control generation behavior and output preferences
 * - **Enrichment Integration**: Support for UI enrichment metadata
 * - **Type Safety**: Comprehensive Valibot validation for all configuration
 *
 * @example Basic generator settings
 * ```typescript
 * import type { Settings } from '@skmtc/core/Settings';
 *
 * const settings: Settings = {
 *   generators: {
 *     'my-generator': {
 *       enabled: true,
 *       config: {
 *         outputPath: './generated',
 *         typescript: true
 *       }
 *     }
 *   },
 *   enrichments: {},
 *   filters: {
 *     includePaths: ['/api/v1/*'],
 *     excludeMethods: ['OPTIONS']
 *   }
 * };
 * ```
 *
 * @example Module package configuration
 * ```typescript
 * import type { ModulePackage } from '@skmtc/core/Settings';
 *
 * const moduleConfig: ModulePackage = {
 *   rootPath: './src/generated',
 *   moduleName: '@my-org/api-client'
 * };
 * ```
 *
 * @module Settings
 */

import { type GeneratorEnrichments, generatorEnrichments } from './Enrichments.ts'
import * as v from 'valibot'
import { type FormatterConfig, formatterConfigs } from './FormatterConfig.ts'
import type { OasRefData } from '@/oas/ref/ref-types.ts'
import { type Method, method } from './Method.ts'
import { hasParentSegment, isAbsolutePath } from '@/helpers/normalizeWorkspacePath.ts'
import { toWorkspacePath } from '@/helpers/toWorkspacePath.ts'
import { DEFAULT_GENERATED_SUFFIX } from '@/helpers/applyGeneratedSuffix.ts'

/**
 * Valibot schema for {@link ModulePackage}.
 *
 * `rootPath` must be a **forward** path: `skmtc.config.json` `basePath` is
 * the common on-disk anchor, so every package sits forward from it.
 * A `..` segment means `basePath` was placed too deep — a misconfig
 * that otherwise misplaces every artifact silently.
 */
export const modulePackage: v.GenericSchema<ModulePackage> = v.object({
  rootPath: v.pipe(
    v.string(),
    v.check(
      rootPath => !hasParentSegment(rootPath),
      'package rootPath must be a forward path with no ".." segments — ' +
        'set skmtc.config.json basePath to a common ancestor of every package ' +
        'so each rootPath is written forward from it'
    )
  ),
  moduleName: v.optional(v.string())
})

/**
 * Valibot schema for `settings.packages` as a whole.
 *
 * Roots are folders compared in canonical spelling ({@link toWorkspacePath}),
 * so two entries for one folder are a mistake however they are spelled, and
 * the workspace root itself is not a package root — with no `packages` every
 * file already imports through the workspace alias, and a root holding every
 * path would also hold every bare module specifier. Roots may nest: a nested
 * root is a subpath export of the package around it.
 */
export const modulePackages: v.GenericSchema<ModulePackage[]> = v.pipe(
  v.array(modulePackage),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return

    const seen = new Map<string, string>()

    for (const { rootPath } of dataset.value) {
      const canonical = toWorkspacePath(rootPath)
      const previous = seen.get(canonical)

      if (canonical === '') {
        addIssue({
          message:
            `package rootPath '${rootPath}' is the workspace root — a package root is a folder ` +
            `below basePath; leave packages unset to import everything through '@/' from basePath`
        })
      } else if (previous !== undefined) {
        addIssue({
          message:
            `package rootPath '${rootPath}' is already listed as '${previous}' — ` +
            `each package root appears once; roots may nest, but not repeat`
        })
      }

      seen.set(canonical, rootPath)
    }
  })
)

/**
 * Configuration for a module package in the generation output.
 *
 * Module packages allow organizing generated code into separate npm packages
 * or modules with custom root paths and naming conventions.
 *
 * @example
 * ```typescript
 * const packages: ModulePackage[] = [
 *   {
 *     rootPath: './packages/api-client',
 *     moduleName: '@myorg/api-client'
 *   },
 *   {
 *     rootPath: './packages/types',
 *     moduleName: '@myorg/api-types'
 *   }
 * ];
 * ```
 */
export type ModulePackage = {
  /** The root file system path for this package */
  rootPath: string
  /** Optional module name for package.json or imports */
  moduleName?: string
}

/**
 * Valibot schema for validating skip paths configuration.
 *
 * Validates `path → method → variant[]` mappings for skipping specific
 * operations. An empty variant array means "every variant of this
 * method"; a populated array names the variants to deny. Methods
 * absent from the inner record are unaffected.
 */
export const skipPaths: v.GenericSchema<SkipPaths> = v.record(
  v.string(),
  v.record(method, v.array(v.string()))
)

/**
 * Valibot schema for validating skip operations configuration.
 *
 * Validates generator-to-skip-paths mappings for skipping operations by generator.
 */
export const skipOperations: v.GenericSchema<SkipOperations> = v.record(v.string(), skipPaths)

/**
 * Valibot schema for {@link SkipModelRefs}. Structurally identical to
 * the operation-arm inner: `refName → variant[]`, with the same
 * empty-array-means-"all variants" rule.
 */
export const skipModelRefs: v.GenericSchema<SkipModelRefs> = v.record(
  v.string(),
  v.array(v.string())
)

/**
 * Valibot schema for validating skip models configuration.
 *
 * Validates generator-to-skip-model-refs mappings for skipping specific
 * models and variants by generator.
 */
export const skipModels: v.GenericSchema<SkipModels> = v.record(v.string(), skipModelRefs)

const skip: v.GenericSchema<Skip> = v.union([skipOperations, skipModels, v.string()])

/**
 * Valibot schema for {@link IncludePaths}. Structurally identical to
 * {@link skipPaths} — both map a path to a `method → variant[]` record
 * — but kept distinct so docstrings can convey the opposite semantics
 * (allow vs deny) and so the two shapes can diverge in the future
 * without breaking the other.
 */
export const includePaths: v.GenericSchema<IncludePaths> = v.record(
  v.string(),
  v.record(method, v.array(v.string()))
)

/**
 * Valibot schema for {@link IncludeOperations}. Maps generator id to
 * {@link IncludePaths}.
 */
export const includeOperations: v.GenericSchema<IncludeOperations> = v.record(
  v.string(),
  includePaths
)

/**
 * Valibot schema for {@link IncludeModelRefs}. Sibling to
 * {@link skipModelRefs} — `refName → variant[]`. Same shape, opposite
 * semantics.
 */
export const includeModelRefs: v.GenericSchema<IncludeModelRefs> = v.record(
  v.string(),
  v.array(v.string())
)

/**
 * Valibot schema for {@link IncludeModels}. Maps generator id to a
 * `refName → variant[]` record.
 */
export const includeModels: v.GenericSchema<IncludeModels> = v.record(v.string(), includeModelRefs)

const include: v.GenericSchema<Include> = v.union([includeOperations, includeModels, v.string()])

/**
 * How a generated file writes an import of another file of its package.
 * An import of a module by its name (`zod`, `@company/sdk`) is not changed.
 *
 * The default is an alias from the package root, with the extension of the
 * file: `@/models/User.ts`. A package that its build resolves with no alias
 * sets `style: 'relative'`. A package whose build needs the extension of
 * the built file (TypeScript `NodeNext`) sets `extension: '.js'`.
 *
 * @example
 * ```typescript
 * // In `src/client/getUser.ts`, an import of `src/models/User.ts`:
 * {}                                           // '@/models/User.ts'
 * { style: 'relative' }                        // '../models/User.ts'
 * { style: 'relative', extension: '.js' }      // '../models/User.js'
 * { extension: '' }                            // '@/models/User'
 * ```
 */
export type ImportSettings = {
  /** `alias` (the default): from the package root, as `@/…`. `relative`: from the folder of the importing file. */
  style?: 'alias' | 'relative'
  /**
   * What replaces the TypeScript extension (`.ts`, `.tsx`, `.mts`, `.cts`) of the imported
   * file: `.js`, or `''` for none. Not set: the extension stays. An import of a folder or of
   * a file of another kind (`pets.json`) keeps its text.
   */
  extension?: string
}

/** Valibot schema for `settings.imports`. See {@link ImportSettings}. */
export const importSettings: v.GenericSchema<ImportSettings> = v.object({
  style: v.optional(v.picklist(['alias', 'relative'])),
  extension: v.optional(
    v.pipe(
      v.string(),
      v.regex(
        /^(\.[A-Za-z0-9]+)?$/,
        "an import extension is '' or a dot and letters, such as '.js'"
      )
    )
  )
})

/**
 * Valibot schema for validating client settings configuration.
 *
 * Validates the complete client settings structure including base paths,
 * packages, include/skip filters, and enrichments.
 */
/**
 * Valibot schema for the gen-maps (`anchors`) settings block. Lives
 * inside {@link clientSettings} as an optional field. See
 * {@link AnchorsSettings} for the consumer-facing fields.
 */
export const anchorsSettings: v.GenericSchema<AnchorsSettings> = v.object({
  enabled: v.boolean(),
  out: v.optional(v.string())
})

/**
 * What `skmtc.config.json#settings.parse.danglingRefs` can list: each kind of
 * `$ref`, and `allOfMember`, a `$ref` that core merges at parse: a member of
 * an `allOf`, also one inside a `oneOf` or `anyOf` member, or a `oneOf` or
 * `anyOf` member merged with the keywords beside the union.
 */
export const danglingRefKinds = [
  'schema',
  'parameter',
  'requestBody',
  'response',
  'header',
  'securityScheme',
  'example',
  'link',
  'allOfMember'
] as const satisfies readonly (OasRefData['refType'] | 'allOfMember')[]

/** A kind of `$ref` that `parse.danglingRefs` can let name nothing. */
export type DanglingRefKind = (typeof danglingRefKinds)[number]

/** Valibot schema for {@link ParseSettings}: `skmtc.config.json#settings.parse`. */
export const parseSettings: v.GenericSchema<ParseSettings> = v.object({
  allOf: v.optional(v.picklist(['strict', 'latestWins'])),
  responseContradictions: v.optional(v.picklist(['strict', 'unknown'])),
  not: v.optional(v.picklist(['strict', 'unknown'])),
  anyOf: v.optional(v.picklist(['union', 'unknown'])),
  danglingRefs: v.optional(v.array(v.picklist(danglingRefKinds))),
  intersections: v.optional(v.picklist(['merge', 'cycles', 'all']))
})

/** Valibot schema for {@link GenerateSettings}: `skmtc.config.json#settings.generate`. */
export const generateSettings: v.GenericSchema<GenerateSettings> = v.object({
  deduplicate: v.optional(v.picklist(['increment', 'none'])),
  fileCase: v.optional(v.picklist(['merge', 'strict']))
})

/**
 * The old name of {@link parseSettings}.
 *
 * @deprecated Use `parseSettings`.
 */
export const systemSettings: v.GenericSchema<ParseSettings> = parseSettings

export const clientSettings: v.GenericSchema<ClientSettings> = v.object({
  basePath: v.optional(
    v.pipe(
      v.string(),
      v.check(
        basePath => !isAbsolutePath(basePath),
        'basePath must be relative to the SKMTC root (the directory containing .skmtc/); ' +
          'absolute paths are not supported because generated output is always written under it'
      ),
      v.check(
        basePath => !hasParentSegment(basePath),
        'basePath must be a forward path with no ".." segments — it is the on-disk anchor ' +
          'every generated file sits below'
      )
    )
  ),
  schemaSource: v.optional(v.string()),
  packages: v.optional(modulePackages),
  enrichments: v.optional(generatorEnrichments),
  include: v.optional(v.array(include)),
  skip: v.optional(v.array(skip)),
  anchors: v.optional(anchorsSettings),
  parse: v.optional(parseSettings),
  system: v.optional(parseSettings),
  generate: v.optional(generateSettings),
  inputDirs: v.optional(v.array(v.string())),
  generatedSuffix: v.optional(v.string()),
  imports: v.optional(importSettings),
  format: v.optional(formatterConfigs)
})

/**
 * Configuration for skipping specific HTTP methods + variants on API paths.
 *
 * Maps `path → method → variant[]`. The variant array uses these conventions:
 *
 * - `[]` (empty) means "every variant of this method" — the equivalent
 *   of pre-variants `[method]`-only entries.
 * - `['main', 'customer']` means "only those variants" — paired with
 *   `include`, a way to opt in a subset; paired with `skip`, a way to
 *   deny a subset.
 * - Method key absent means "this method is not affected by the entry".
 *
 * @example
 * ```typescript
 * const skipPaths: SkipPaths = {
 *   '/admin/users': { get: [], post: [] },                // skip all variants of both
 *   '/quotes/{id}': { patch: ['description', 'validity'] } // skip just two variants
 * };
 * ```
 */
export type SkipPaths = Record<string, Partial<Record<Method, string[]>>>

/**
 * Configuration for skipping specific model refNames + variants.
 *
 * Maps `refName → variant[]`. The variant array uses the same
 * conventions as {@link SkipPaths}:
 *
 * - `[]` (empty) means "every variant of this refName" — the equivalent
 *   of pre-variants whole-model entries.
 * - `['main', 'coercive']` means "only those variants" — paired with
 *   `include`, a way to opt in a subset; paired with `skip`, a way to
 *   deny a subset.
 * - refName key absent means "this refName is not affected by the entry".
 *
 * @example
 * ```typescript
 * const skipModelRefs: SkipModelRefs = {
 *   'InternalModel': [],              // skip all variants
 *   'Customer':      ['coercive']     // skip just one variant
 * };
 * ```
 */
export type SkipModelRefs = Record<string, string[]>

/**
 * Configuration for skipping model generation by generator type.
 *
 * Maps generator keys to {@link SkipModelRefs} configurations for
 * excluding specific models (and their variants) from generation.
 *
 * Model names are matched exactly against the schema's refName; variant
 * names are matched exactly against the per-model variant key.
 *
 * @example
 * ```typescript
 * const skipModels: SkipModels = {
 *   'typescript-models': { 'InternalModel': [], 'DebugInfo': [] },
 *   'validation':        { 'TempModel': [] }
 * };
 * ```
 */
export type SkipModels = Record<string, SkipModelRefs>

/**
 * Configuration for skipping operation generation by generator type.
 *
 * Maps generator keys to {@link SkipPaths} configurations for excluding
 * specific operations from generation.
 *
 * @example
 * ```typescript
 * const skipOperations: SkipOperations = {
 *   'api-client': {
 *     '/internal/**': ['*'],
 *     '/admin': ['delete']
 *   }
 * };
 * ```
 */
export type SkipOperations = Record<string, SkipPaths>

/**
 * Union type representing different skip configurations.
 *
 * Can be either operation-specific skipping, model-specific skipping,
 * or a simple string pattern for broad exclusions.
 */
export type Skip = SkipOperations | SkipModels | string

/**
 * Allow-list counterpart to {@link SkipPaths}. Same `path → method →
 * variant[]` shape and the same `[]`-means-"all variants" rule, but
 * with opposite semantics: only matching `(path, method, variant)`
 * tuples are admitted. Matching is exact on path, method, and variant
 * name. No wildcards or globs.
 *
 * @example
 * ```typescript
 * const includePaths: IncludePaths = {
 *   '/customers': { post: [] },                 // all variants of POST
 *   '/quotes/{id}': { patch: ['description'] }  // only the 'description' variant
 * };
 * ```
 */
export type IncludePaths = Record<string, Partial<Record<Method, string[]>>>

/**
 * Allow-list counterpart to {@link SkipModelRefs}. Same
 * `refName → variant[]` shape and the same `[]`-means-"all variants"
 * rule, but with opposite semantics: only matching `(refName, variant)`
 * tuples are admitted. Matching is exact on refName and variant name.
 * No wildcards or globs.
 *
 * @example
 * ```typescript
 * const includeModelRefs: IncludeModelRefs = {
 *   'Customer': [],            // all variants of Customer
 *   'Order':    ['coercive']   // only the 'coercive' variant of Order
 * };
 * ```
 */
export type IncludeModelRefs = Record<string, string[]>

/**
 * Allow-list counterpart to {@link SkipModels}. Maps generator id to
 * {@link IncludeModelRefs}.
 *
 * @example
 * ```typescript
 * const includeModels: IncludeModels = {
 *   '@skmtc/gen-zod-variants': { 'Customer': [], 'Order': ['coercive'] }
 * };
 * ```
 */
export type IncludeModels = Record<string, IncludeModelRefs>

/**
 * Allow-list counterpart to {@link SkipOperations}. Maps generator id
 * to {@link IncludePaths}.
 *
 * @example
 * ```typescript
 * const includeOperations: IncludeOperations = {
 *   '@skmtc/gen-shadcn-form': {
 *     '/customers': ['post'],
 *     '/locations': ['post']
 *   }
 * };
 * ```
 */
export type IncludeOperations = Record<string, IncludePaths>

/**
 * Union type representing allow-list filter entries. Mirrors the
 * {@link Skip} shape so the two can be combined consistently in
 * {@link ClientSettings}:
 *
 * - A string entry like `'@skmtc/gen-form'` includes the whole generator
 *   (every operation/model it would otherwise emit).
 * - An {@link IncludeOperations} entry includes specific (path, method)
 *   pairs for one operation generator.
 * - An {@link IncludeModels} entry includes specific refNames for one
 *   model generator.
 *
 * **Presence is the gate.** When `include` is `undefined` or `[]`, no
 * filter is active (everything emits as if no include were set).
 * When `include` is set and non-empty, only generators / operations /
 * models matching at least one entry will emit; everything else is
 * silently filtered out.
 *
 * **Precedence vs `skip`:** `include` builds the candidate set, `skip`
 * removes from it. An operation that's in both an `include` allow-list
 * entry AND a `skip` deny-list entry is skipped. This mirrors
 * `tsconfig.json`'s `include` + `exclude` pair.
 */
export type Include = IncludeOperations | IncludeModels | string

/**
 * Main configuration object for SKMTC client settings.
 *
 * Controls various aspects of code generation including output paths,
 * package organization, enrichments, and selective skipping of content.
 *
 * @example Basic configuration
 * ```typescript
 * const settings: ClientSettings = {
 *   basePath: './src/generated',
 *   skip: [
 *     'InternalModel',  // Skip specific model
 *     {
 *       'api-client': {
 *         '/admin/**': ['*']  // Skip all admin operations
 *       }
 *     }
 *   ]
 * };
 * ```
 *
 * @example Advanced configuration with enrichments
 * ```typescript
 * // OAS enrichment hierarchy: generatorId → path → method → { table | form | input }
 * const settings: ClientSettings = {
 *   basePath: './generated',
 *   packages: [
 *     {
 *       rootPath: './packages/client',
 *       moduleName: '@company/api-client'
 *     }
 *   ],
 *   enrichments: {
 *     'react-forms': {
 *       '/users': {
 *         post: { form: { title: 'Create User', fields: [] } }
 *       }
 *     }
 *   },
 *   skip: [
 *     {
 *       'api-client': {
 *         '/health': ['get']
 *       }
 *     }
 *   ]
 * };
 * ```
 */
/**
 * Per-project gen-maps (`anchors`) configuration. Lives at
 * `skmtc.config.json#settings.anchors`.
 *
 * v1 honours the two fields below. Future fields (parser choice,
 * gzip compression, map toggle) will land additively as the
 * Phase G adapter swap and Phase D polish work proceeds.
 */
export type AnchorsSettings = {
  /**
   * Master switch. `true` emits a sidecar per generated source file
   * and a project-level generation map. `false` (or omitted) runs
   * generation as if gen-maps didn't exist — zero overhead.
   */
  enabled: boolean
  /**
   * Output directory for sidecars + generation map, relative to
   * `.skmtc/<project>/`. Defaults to `'.maps'` when omitted. The
   * `skmtc init` template gitignores the `.maps` subtree by default
   * since sidecars are build output, not source.
   */
  out?: string
}

/**
 * How the OpenAPI parser treats what it cannot read faithfully, or reads
 * another way (`skmtc.config.json#settings.parse`). Each setting's default parses
 * as core always did: `strict` fails the schema, and `removeErroredItems`
 * removes each item that uses it.
 */
export type ParseSettings = {
  /**
   * `latestWins`: where `allOf` members contradict, the later member's
   * keyword wins, with one warning for each schema where it happens.
   */
  allOf?: 'strict' | 'latestWins'
  /**
   * `unknown`: a response whose schema fails gets an `unknown` schema (any
   * body), with an error at the response, and the operation stays.
   */
  responseContradictions?: 'strict' | 'unknown'
  /**
   * `unknown`: a schema with `not` parses with its other keywords, and keeps
   * its `not` as an `OasUnknown`.
   */
  not?: 'strict' | 'unknown'
  /**
   * `union` (the default): an `anyOf` is a union, as a `oneOf` is, and the
   * keywords next to it merge into each member. `unknown`: as Cloudflare's
   * `cf` reads it, an `anyOf` is any value. The schema parses with its other
   * keywords and without the `anyOf`, with one warning for each schema.
   */
  anyOf?: 'union' | 'unknown'
  /**
   * The kinds of `$ref` that may name nothing in the document. A dangling
   * `$ref` of a listed kind stays, with a warning, and resolving it throws
   * `DanglingRefError` for the generator to handle. A dangling `$ref` of any
   * other kind is a parse error, and what holds it is removed, with what uses
   * that. `allOfMember` is core's own choice, made at parse: a `$ref` that
   * core merges (a member of an `allOf`, also inside a `oneOf` or `anyOf`
   * member, or a union member merged with the keywords beside the union) is
   * left out of the merge, so its properties are not in the model. The
   * default, `[]`, lists none.
   */
  danglingRefs?: DanglingRefKind[]
  /**
   * The `$ref`s that stay refs where core would merge their target in: the
   * members of an `allOf`, and the members of a `oneOf` or `anyOf` with a
   * keyword beside it that merges into each member. The schema is then an
   * `OasIntersection` of the refs and one schema that the other members merge
   * into. `cycles` (the default): a `$ref` whose target leads back to the
   * schema that holds it. `all`: each one. `merge`: none. A property that
   * `allOf`s the schema it is in is then a model that refers to itself, and
   * a merge that needs its own result is an `INVALID_SCHEMA` error.
   */
  intersections?: 'merge' | 'cycles' | 'all'
}

/**
 * How a run resolves two definitions that claim one name, and two files
 * whose paths differ only in case (`skmtc.config.json#settings.generate`).
 * Each default lets the run go on. The other value fails the subject, for a
 * project that fixes the names: in a naming static of a cloned generator,
 * with an enrichment, or with an override.
 */
export type GenerateSettings = {
  /**
   * `increment` (the default): the second model that claims a name in a
   * scope gets a counter (`AuditLog2`), with one warning for each. The scope
   * is the language's: a file, or a package. `none`: the second model fails
   * with `Registered definition mismatch`.
   */
  deduplicate?: 'increment' | 'none'
  /**
   * `merge` (the default): an export path that differs from another one only
   * in case is that path, in the spelling that was seen first, so the
   * definitions of both go into one file. `strict`: the second file fails,
   * because a file system that ignores case sees one file.
   */
  fileCase?: 'merge' | 'strict'
}

/**
 * The old name of {@link ParseSettings}.
 *
 * @deprecated Use `ParseSettings`.
 */
export type SystemSettings = ParseSettings

export type ClientSettings = {
  /** Base output path for generated files */
  basePath?: string
  /** Array of module package configurations */
  packages?: ModulePackage[]
  /** Custom enrichments for extending generation */
  enrichments?: GeneratorEnrichments
  /**
   * Allow-list filter applied before {@link skip}. When set and
   * non-empty, only generators / operations / models matching an
   * entry are emitted; everything else is silently filtered out.
   * See {@link Include} for the per-entry shape and precedence rules.
   */
  include?: Include[]
  /** Array of skip (deny-list) configurations to exclude content */
  skip?: Skip[]
  /**
   * Gen-maps (`anchors`) configuration. When `enabled: true`, the CLI
   * emits per-file sidecars and a generation map alongside the
   * generated artifacts. Omitted by default; the feature is opt-in
   * in v1. See {@link AnchorsSettings}.
   */
  anchors?: AnchorsSettings
  /** How the OpenAPI parser treats what it cannot read faithfully. See {@link ParseSettings}. */
  parse?: ParseSettings
  /**
   * The old name of {@link parse}. Read only when `parse` is not set.
   *
   * @deprecated Use `parse`. `skmtc migrate config <project>` moves it.
   */
  system?: ParseSettings
  /** How a run resolves a clash of two names or of two file paths. See {@link GenerateSettings}. */
  generate?: GenerateSettings
  /**
   * Preview input-matcher discovery directories (project-root relative, e.g.
   * `src/fields`, `src/inputs`). A preview/hub concern: the generation engine
   * ignores it. Declared here so the CLI preserves it when reading `skmtc.config.json`
   * and carries it through `skmtc push` to the hub.
   */
  inputDirs?: string[]
  /**
   * Filename suffix the engine injects into every projection export
   * path, before the extension (`CreateForm.tsx` →
   * `CreateForm.generated.tsx`). Defaults to `'.generated'`; set `''`
   * to disable injection. Injection is idempotent, so generators that
   * hardcode the suffix in `toExportPath` keep producing identical
   * paths. The suffix marks a file as engine-owned — overwritten on
   * every generate.
   */
  generatedSuffix?: string
  /** How a generated file writes an import of another file of its package. See {@link ImportSettings}. */
  imports?: ImportSettings
  /**
   * The formatters that the host runs on the generated files after the run, each
   * with its options and, if wanted, its files. For each file, the first item
   * that takes it is used. The engine itself never formats. Files of a language whose
   * formatter is not in the list stay as they are, and an empty list formats
   * nothing. Without the setting, the CLI formats nothing, and a server uses the
   * formatters that it has.
   */
  format?: FormatterConfig[]
}

/** The client settings that a run always gives a value. */
type DefaultedSettings = {
  /** The folder that the paths of the generated files start at, as the settings write it. `''` for the SKMTC root. */
  basePath: string
  /** The packages of the generated files. Empty when the settings have none. */
  packages: ModulePackage[]
  /** The enrichments, by generator. Empty when the settings have none. */
  enrichments: GeneratorEnrichments
  /** The allow-list. Empty when the settings have none: then no filter applies. */
  include: Include[]
  /** The deny-list. Empty when the settings have none. */
  skip: Skip[]
  /** The suffix of each generated file, or `''` for none. */
  generatedSuffix: string
  /** How the run resolves a clash of two names or of two file paths. */
  generate: Required<GenerateSettings>
}

/**
 * The settings of a run, which `context.settings` holds and `Lang.createFile`
 * gets: {@link ClientSettings} with the default of each setting that generation
 * reads. A run with no settings has one too ({@link toRunSettings}).
 */
export type RunSettings = Omit<ClientSettings, keyof DefaultedSettings> & DefaultedSettings

/** The settings of a run, from the settings that the host gives, if any. */
export const toRunSettings = (settings: ClientSettings | undefined): RunSettings => ({
  ...settings,
  basePath: settings?.basePath ?? '',
  packages: settings?.packages ?? [],
  enrichments: settings?.enrichments ?? {},
  include: settings?.include ?? [],
  skip: settings?.skip ?? [],
  generatedSuffix: settings?.generatedSuffix ?? DEFAULT_GENERATED_SUFFIX,
  generate: {
    deduplicate: settings?.generate?.deduplicate ?? 'increment',
    fileCase: settings?.generate?.fileCase ?? 'merge'
  }
})

/**
 * Configuration for SKMTC client with optional project identification.
 *
 * Extends client settings with an optional project key for multi-project
 * environments or organizational contexts.
 */
export type SkmtcClientConfig = {
  /** Url of the server when running locally */
  serverUrl?: string
  /** Optional project identifier for organizational contexts */
  projectKey?: string
  /**
   * skmtc-hub push destination in `@<account>/<slug>` form (the account may be
   * a user or an org) — the `skmtc push` target, analogous to a git remote.
   * Ignored by `skmtc generate`; consumed only by `skmtc push`.
   */
  project?: string
  /**
   * skmtc-hub API binding in `@<account>/<slug>` form — the registered schema
   * this project's `source` maps to on the hub, analogous to a git remote.
   * Recorded by `skmtc project create` (the schema-register write-back) so a
   * re-run versions the same API instead of creating a duplicate. Ignored by
   * `skmtc generate`.
   */
  api?: string
  /** Optional schema path or url for OpenAPI schema */
  source?: string
  /** Client settings for customizing generation behavior */
  settings: ClientSettings
}

/**
 * Valibot schema for validating SKMTC client configuration.
 *
 * Validates the complete client configuration including project key
 * and client settings structure.
 */
export const skmtcClientConfig: v.GenericSchema<SkmtcClientConfig> = v.object({
  serverUrl: v.optional(v.string()),
  projectKey: v.optional(v.string()),
  project: v.optional(v.string()),
  api: v.optional(v.string()),
  source: v.optional(v.string()),
  settings: clientSettings
})
