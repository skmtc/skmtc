/**
 * @fileoverview Generator Key System for SKMTC Core
 *
 * This module provides a comprehensive type-safe key system for identifying and
 * organizing generated content within the SKMTC pipeline. Generator keys provide
 * unique identification for operations, models, and other generated artifacts,
 * ensuring proper organization and preventing collisions.
 *
 * The key system uses branded types to ensure type safety and provides utilities
 * for creating, parsing, and manipulating keys throughout the generation process.
 *
 * ## Key Features
 *
 * - **Type Safety**: Branded types prevent mixing different kinds of keys
 * - **Unique Identification**: Composite keys ensure global uniqueness
 * - **Parsing Utilities**: Safe extraction of components from composite keys
 * - **Generator Organization**: Clear mapping between generators and their artifacts
 * - **Reference Integration**: Seamless integration with OpenAPI reference system
 *
 * @example Creating an OAS operation generator key
 * ```typescript
 * import { toOasOperationGeneratorKey, fromGeneratorKey } from '@skmtc/core/GeneratorKeys';
 *
 * const key = toOasOperationGeneratorKey({
 *   generatorId: 'api-client',
 *   path: '/users',
 *   method: 'get'
 * });
 *
 * const parsed = fromGeneratorKey(key);
 * if (parsed.type === 'oasOperation') {
 *   console.log(parsed); // { type: 'oasOperation', generatorId: 'api-client', path: '/users', method: 'get' }
 * }
 * ```
 *
 * @example Working with model keys
 * ```typescript
 * import { toModelGeneratorKey } from '@skmtc/core/GeneratorKeys';
 * import type { RefName } from '@skmtc/core/RefName';
 *
 * const modelKey = toModelGeneratorKey({
 *   generatorId: 'typescript-models',
 *   ref: { refName: 'User' as RefName, refPath: '#/components/schemas' },
 *   variant: 'main'
 * });
 * ```
 *
 * @module GeneratorKeys
 */

import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
import type { Brand } from '@/types/Brand.ts'
import { type Method, isMethod } from '@/types/Method.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { fromModelKey, isPointerKey, toModelKey, type RefParts } from '@/helpers/refFns.ts'

/**
 * Template literal type for OAS operation generator keys before branding.
 * Format: `generatorId|path|method|variant`
 * (e.g., 'api-client|/users|get|main', 'forms|/quotes|patch|customer').
 *
 * The trailing `variant` segment carries the operation-variant axis
 * (see {@link Variant}). For variants-unaware generators it is always
 * `'main'`; for variants-aware generators it carries the per-call
 * variant name.
 */
export type NakedOasOperationGeneratorKey = `${string}|${string}|${Method}|${string}`

/**
 * Template literal type for model generator keys before branding.
 * Format: `generatorId|modelKey|variant`, where the model key is a component's
 * `refName`, or the whole pointer of a ref into the document's content
 * (e.g., 'typescript-models|User|main',
 * 'zod-schemas|Customer|coercive').
 *
 * The trailing `variant` segment carries the model-variant axis
 * (see {@link Variant}). For variants-unaware generators it is always
 * `'main'`; for variants-aware generators it carries the per-call
 * variant name. The shape mirrors the operation key so the integrity
 * check in `ModelDriver.affirmDefinition` catches a variants-aware
 * generator that forgot to fold `variant` into its `toIdentifier`.
 */
export type NakedModelGeneratorKey = `${string}|${string}|${string}`

/**
 * Template literal type for webhook generator keys before branding.
 * Format: `generatorId|webhook|name|method|variant`
 * (e.g., 'webhook-handlers|webhook|newPet|post|main').
 *
 * The literal `webhook` segment in position 2 distinguishes webhook keys
 * (5 segments) from operation keys (`generatorId|path|method|variant`, 4
 * segments), so a webhook named `users` never collides with a path
 * `/users` in the key space or the `(name, exportPath)` cache. The
 * trailing `variant` segment carries the variant axis (see {@link Variant}).
 */
export type NakedWebhookGeneratorKey = `${string}|webhook|${string}|${Method}|${string}`

/**
 * Raw string format for Index generator keys:
 * `generatorId|index|exportPath|path`.
 *
 * An Index is a place, not a subject — many subjects insert definitions into
 * one — so its key cannot name a subject the way an operation's does. It
 * names where the Index is: its file and the path of identifier names that
 * leads to it from the file's Index (`PetsController`, or
 * `PetsController.Companion`). Every subject that inserts into it computes
 * the same one, and the `generatorId` segment is what the integrity check
 * compares, so a second generator claiming that declaration fails rather
 * than silently inheriting it.
 *
 * There is no variant segment. Whether the variants of a subject share an
 * Index is the generator's decision, made through the Index's name: one
 * that folds the variant into the name gets an Index per variant.
 *
 * The literal `index` segment in position 2 keeps the key disjoint from the
 * 4-segment operation key, whose position 3 is a method.
 */
export type NakedIndexGeneratorKey = `${string}|index|${string}|${string}`

/**
 * Branded type for OAS operation generator keys.
 *
 * Uniquely identifies a generator processing a specific OpenAPI operation —
 * encodes generator ID, API path, and HTTP method.
 */
export type OasOperationGeneratorKey = Brand<
  NakedOasOperationGeneratorKey,
  'OasOperationGeneratorKey'
>

/**
 * Branded type for model generator keys.
 *
 * Model generator keys uniquely identify generators that process
 * OpenAPI schema models. The key encodes the generator ID and
 * the schema reference name.
 */
export type ModelGeneratorKey = Brand<NakedModelGeneratorKey, 'ModelGeneratorKey'>

/**
 * Branded type for webhook generator keys.
 *
 * Sibling to {@link OasOperationGeneratorKey} for the OpenAPI 3.1 webhook
 * subject. The literal `webhook` discriminator segment keeps it from
 * colliding with operation keys in the `(name, exportPath)` cache and the
 * key space.
 */
export type WebhookGeneratorKey = Brand<NakedWebhookGeneratorKey, 'WebhookGeneratorKey'>

/**
 * Branded type for Index generator keys — the key a definition whose value
 * is an Index carries. See {@link NakedIndexGeneratorKey}.
 */
export type IndexGeneratorKey = Brand<NakedIndexGeneratorKey, 'IndexGeneratorKey'>

/**
 * Branded type for generator-only keys.
 *
 * Generator-only keys identify generators that don't process specific
 * operations or models, but generate global artifacts like configuration
 * files, base classes, or utility modules.
 */
export type GeneratorOnlyKey = Brand<string, 'GeneratorOnlyKey'>

/**
 * Union type of all possible generator key types.
 *
 * Generator keys serve as unique identifiers for different types of
 * code generators in the SKMTC system. They enable tracking, caching,
 * and dependency management between generated artifacts.
 *
 * @example
 * ```typescript
 * import { toRefParts } from '@skmtc/core/refFns'
 *
 * // OAS operation generator key
 * const opKey: GeneratorKey = toOasOperationGeneratorKey({
 *   generatorId: 'api-client',
 *   path: '/users/{id}',
 *   method: 'get'
 * });
 *
 * // Model generator key
 * const modelKey: GeneratorKey = toModelGeneratorKey({
 *   generatorId: 'typescript-types',
 *   ref: toRefParts({ $ref: '#/components/schemas/User' }),
 *   variant: 'main'
 * });
 *
 * // Generator-only key
 * const globalKey: GeneratorKey = toGeneratorOnlyKey({
 *   generatorId: 'api-config'
 * });
 * ```
 */
export type GeneratorKey =
  | OasOperationGeneratorKey
  | WebhookGeneratorKey
  | ModelGeneratorKey
  | IndexGeneratorKey
  | GeneratorOnlyKey

/**
 * Arguments for {@link toOasOperationGeneratorKey}.
 *
 * Can specify operation details directly or provide an OasOperation
 * object from which the path and method will be extracted. The
 * `variant` segment is always required so the resulting key
 * disambiguates per-variant Definitions (see {@link Variant}).
 */
type ToOasOperationGeneratorKeyArgs =
  | {
      /** Unique identifier for the generator */
      generatorId: string
      /** API path (e.g., '/users/{id}') */
      path: string
      /** HTTP method */
      method: Method
      /** Operation variant name — omitted means `'main'` */
      variant?: string
    }
  | {
      /** Unique identifier for the generator */
      generatorId: string
      /** OpenAPI operation object containing path and method */
      operation: OasOperation
      /** Operation variant name — omitted means `'main'` */
      variant?: string
    }

/**
 * Creates an OAS operation generator key from generator ID and operation details.
 *
 * Uniquely identifies a generator processing a specific API operation. The
 * key format is: `generatorId|path|method`.
 *
 * @param args - Key construction arguments
 * @returns A branded OasOperationGeneratorKey
 *
 * @example With explicit path and method
 * ```typescript
 * const key = toOasOperationGeneratorKey({
 *   generatorId: 'api-client',
 *   path: '/users/{id}',
 *   method: 'get'
 * });
 * // Result: 'api-client|/users/{id}|get' (branded)
 * ```
 *
 * @example With OasOperation object
 * ```typescript
 * import { nothing } from '@skmtc/core/Nothing'
 * import { OasOperation } from '@skmtc/core/OasOperation'
 *
 * const operation = new OasOperation({
 *   operationId: nothing,
 *   externalDocs: nothing,
 *   path: '/posts',
 *   method: 'post',
 *   pathItem: nothing,
 *   summary: nothing,
 *   description: nothing,
 *   requestBody: nothing,
 *   responses: {},
 *   security: nothing,
 *   servers: nothing
 * });
 *
 * const key = toOasOperationGeneratorKey({
 *   generatorId: 'rest-client',
 *   operation
 * });
 * // Result: 'rest-client|/posts|post' (branded)
 * ```
 */
export const toOasOperationGeneratorKey = ({
  generatorId,
  variant = DEFAULT_VARIANT,
  ...rest
}: ToOasOperationGeneratorKeyArgs): OasOperationGeneratorKey => {
  const { path, method } = 'operation' in rest ? rest.operation : rest

  const nakedKey: NakedOasOperationGeneratorKey = `${generatorId}|${path}|${method}|${variant}`

  return nakedKey as OasOperationGeneratorKey
}

/**
 * Arguments for {@link toWebhookGeneratorKey}.
 *
 * Can specify webhook details directly or provide an {@link OasWebhook}
 * object from which the name and method will be extracted. The `variant`
 * segment is always required so the resulting key disambiguates
 * per-variant Definitions (see {@link Variant}).
 */
type ToWebhookGeneratorKeyArgs =
  | {
      /** Unique identifier for the generator */
      generatorId: string
      /** Webhook name (the `webhooks` map key — NOT a URL path) */
      name: string
      /** HTTP method */
      method: Method
      /** Webhook variant name — omitted means `'main'` */
      variant?: string
    }
  | {
      /** Unique identifier for the generator */
      generatorId: string
      /** OpenAPI webhook object containing name and method */
      webhook: OasWebhook
      /** Webhook variant name — omitted means `'main'` */
      variant?: string
    }

/**
 * Creates a webhook generator key from generator ID and webhook details.
 *
 * Sibling to {@link toOasOperationGeneratorKey} for the 3.1 webhook subject.
 * Format: `generatorId|webhook|name|method|variant`. The literal `webhook`
 * segment keeps webhook keys from colliding with operation keys.
 */
export const toWebhookGeneratorKey = ({
  generatorId,
  variant = DEFAULT_VARIANT,
  ...rest
}: ToWebhookGeneratorKeyArgs): WebhookGeneratorKey => {
  const { name, method } = 'webhook' in rest ? rest.webhook : rest

  const nakedKey: NakedWebhookGeneratorKey = `${generatorId}|webhook|${name}|${method}|${variant}`

  return nakedKey as WebhookGeneratorKey
}

/**
 * Arguments for {@link toIndexGeneratorKey}.
 */
export type ToIndexGeneratorKeyArgs = {
  /** The generator that owns the Index. */
  generatorId: string
  /** The file the Index is in. */
  exportPath: string
  /**
   * The identifier names that lead from the file's Index to this one, its
   * own name last.
   */
  path: string[]
}

/**
 * Build the key for a definition whose value is an Index.
 *
 * Every subject that inserts into the Index computes the same key, because
 * its file and path are functions of the subject the same way an identifier
 * name is.
 */
export const toIndexGeneratorKey = ({
  generatorId,
  exportPath,
  path
}: ToIndexGeneratorKeyArgs): IndexGeneratorKey => {
  const nakedKey: NakedIndexGeneratorKey =
    `${generatorId}|index|${escapeKeySegment(exportPath)}|${path.map(toPathStep).join('.')}`

  return nakedKey as IndexGeneratorKey
}

/**
 * An unescaped `|` in a segment would add a segment, so the key would still
 * compare equal to itself, while `isIndexGeneratorKey` rejected it on arity
 * and `fromGeneratorKey` fell through to `generator-only` with the whole key
 * as the generator id. Attribution would then record that, with nothing
 * reporting a problem.
 *
 * `%` is escaped first so the mapping round-trips: without it a segment
 * holding the literal text `%7C` would come back out of
 * {@link fromGeneratorKey} as `|`.
 */
const escapeKeySegment = (segment: string): string =>
  segment.replaceAll('%', '%25').replaceAll('|', '%7C')

/**
 * One step of an Index path in a key: escaped like a segment, and with `.`
 * escaped too, since `.` joins the steps. Without it `['A.B']` and
 * `['A', 'B']` would make one key.
 */
const toPathStep = (step: string): string => escapeKeySegment(step).replaceAll('.', '%2E')

/** Reverses {@link toPathStep} for one step. */
const fromPathStep = (step: string): string => unescapeKeySegment(step.replaceAll('%2E', '.'))

/** Reverses {@link escapeKeySegment}: `%` last, so `%257C` returns `%7C`. */
const unescapeKeySegment = (segment: string): string =>
  segment.replaceAll('%7C', '|').replaceAll('%25', '%')

/**
 * Arguments for {@link toModelGeneratorKey}.
 *
 * The `variant` segment is always required so the resulting key
 * disambiguates per-variant Definitions (see {@link Variant}).
 */
type ToModelGeneratorKeyArgs = {
  /** Unique identifier for the generator */
  generatorId: string
  /**
   * The model's ref. A component's key holds its `refName`; any other
   * target's key holds its whole pointer (`toModelKey`), so two targets that
   * share a `refName` get two keys.
   */
  ref: RefParts
  /** Model variant name — omitted means `'main'` */
  variant?: string
}

/**
 * Creates a model generator key from generator ID, schema reference name,
 * and variant.
 *
 * Model generator keys uniquely identify generators processing specific
 * OpenAPI schema models for a given variant. The key format is:
 * `generatorId|modelKey|variant`: a component's `refName`, or the whole
 * pointer of any other target, with `%` and `|` escaped.
 *
 * @param args - Model generator key arguments
 * @returns A branded ModelGeneratorKey
 *
 * @example
 * ```typescript
 * import { toRefParts } from '@skmtc/core/refFns'
 *
 * const key = toModelGeneratorKey({
 *   generatorId: 'typescript-interfaces',
 *   ref: toRefParts({ $ref: '#/components/schemas/User' }),
 *   variant: 'main'
 * });
 * // Result: 'typescript-interfaces|User|main' (branded)
 *
 * const coercive = toModelGeneratorKey({
 *   generatorId: 'zod-schemas',
 *   ref: toRefParts({ $ref: '#/components/schemas/CreateUserRequest' }),
 *   variant: 'coercive'
 * });
 * // Result: 'zod-schemas|CreateUserRequest|coercive' (branded)
 * ```
 */
export const toModelGeneratorKey = ({
  generatorId,
  ref,
  variant = DEFAULT_VARIANT
}: ToModelGeneratorKeyArgs): ModelGeneratorKey => {
  const modelKey = toModelKey(ref)
  // A pointer can hold `|` (a property named `a|b`). A component's key stays its bare name.
  const segment = isPointerKey(modelKey) ? escapeKeySegment(modelKey) : modelKey
  const nakedKey: NakedModelGeneratorKey = `${generatorId}|${segment}|${variant}`

  return nakedKey as ModelGeneratorKey
}

/**
 * Arguments for {@link toGeneratorOnlyKey}.
 */
type ToGeneratorOnlyKeyArgs = {
  /** Unique identifier for the generator */
  generatorId: string
}

/**
 * Creates a generator-only key for global/utility generators.
 *
 * Generator-only keys identify generators that produce artifacts not tied
 * to specific operations or models, such as configuration files, base classes,
 * utilities, or documentation.
 *
 * @param args - Generator-only key arguments
 * @returns A branded GeneratorOnlyKey
 *
 * @example
 * ```typescript
 * const configKey = toGeneratorOnlyKey({
 *   generatorId: 'api-config'
 * });
 * // Result: 'api-config' (branded)
 *
 * const utilsKey = toGeneratorOnlyKey({
 *   generatorId: 'common-utilities'
 * });
 * // Result: 'common-utilities' (branded)
 * ```
 */
export const toGeneratorOnlyKey = ({ generatorId }: ToGeneratorOnlyKeyArgs): GeneratorOnlyKey => {
  const nakedKey: string = `${generatorId}`

  return nakedKey as GeneratorOnlyKey
}

/**
 * Type guard to check if a value is a valid GeneratorKey.
 *
 * This function validates that the argument is one of the three
 * generator key types: operation, model, or generator-only.
 *
 * @param arg - Value to check
 * @returns True if the value is a valid GeneratorKey
 *
 * @example
 * ```typescript
 * const key = 'api-client|/users|get';
 *
 * if (isGeneratorKey(key)) {
 *   // key is now typed as GeneratorKey
 *   const generatorId = toGeneratorId(key);
 *   console.log(generatorId); // 'api-client'
 * }
 * ```
 */
export const isGeneratorKey = (arg: unknown): arg is GeneratorKey => {
  return (
    isModelGeneratorKey(arg) ||
    isOasOperationGeneratorKey(arg) ||
    isWebhookGeneratorKey(arg) ||
    isGeneratorOnlyKey(arg)
  )
}

/**
 * Type guard to check if a value is a valid OasOperationGeneratorKey.
 *
 * Validates that the argument is a string with the correct format:
 * `generatorId|path|method|variant` where each part is non-empty, path
 * starts with `/` and method is a valid HTTP method.
 *
 * @param arg - Value to check
 * @returns True if the value is a valid OasOperationGeneratorKey
 *
 * @example
 * ```typescript
 * const key = 'api-client|/users/{id}|get';
 *
 * if (isOasOperationGeneratorKey(key)) {
 *   // key is now typed as OasOperationGeneratorKey
 *   const obj = fromGeneratorKey(key);
 *   if (obj.type === 'oasOperation') {
 *     console.log(obj.generatorId); // 'api-client'
 *     console.log(obj.path);        // '/users/{id}'
 *     console.log(obj.method);      // 'get'
 *   }
 * }
 * ```
 */
export const isOasOperationGeneratorKey = (arg: unknown): arg is OasOperationGeneratorKey => {
  if (typeof arg !== 'string') {
    return false
  }

  const keyTokens = arg.split('|')

  if (keyTokens.length !== 4) {
    return false
  }

  const [generatorId, path, method, variant] = keyTokens

  if (typeof generatorId !== 'string' || !generatorId.length) {
    return false
  }

  // An OpenAPI path starts with `/`. Checking it keeps a key whose second
  // segment is not a path (`gen|mutation|query|main`) from parsing as an
  // operation.
  if (typeof path !== 'string' || !path.startsWith('/')) {
    return false
  }

  if (!isMethod(method)) {
    return false
  }

  if (typeof variant !== 'string' || !variant.length) {
    return false
  }

  return true
}

/**
 * Type guard to check if a value is a valid {@link WebhookGeneratorKey}.
 *
 * Validates the format `generatorId|webhook|name|method|variant`: five
 * pipe-delimited segments with a literal `webhook` discriminator in
 * position 2, a valid HTTP method, and non-empty `generatorId` / `name` /
 * `variant`. The 5-segment shape (and the `webhook` literal) is what keeps
 * it disjoint from the 4-segment operation key.
 */
export const isWebhookGeneratorKey = (arg: unknown): arg is WebhookGeneratorKey => {
  if (typeof arg !== 'string') {
    return false
  }

  const keyTokens = arg.split('|')

  if (keyTokens.length !== 5) {
    return false
  }

  const [generatorId, discriminator, name, method, variant] = keyTokens

  if (typeof generatorId !== 'string' || !generatorId.length) {
    return false
  }

  if (discriminator !== 'webhook') {
    return false
  }

  if (typeof name !== 'string' || !name.length) {
    return false
  }

  if (!isMethod(method)) {
    return false
  }

  if (typeof variant !== 'string' || !variant.length) {
    return false
  }

  return true
}

/**
 * Type guard to check if a value is a valid {@link IndexGeneratorKey}.
 *
 * Validates `generatorId|index|exportPath|path`: four pipe-delimited
 * segments with a literal `index` discriminator in position 2. That literal
 * keeps it disjoint from the operation key, which is also four segments but
 * carries a path in position 2 and a method in position 3.
 */
export const isIndexGeneratorKey = (arg: unknown): arg is IndexGeneratorKey => {
  if (typeof arg !== 'string') {
    return false
  }

  const keyTokens = arg.split('|')

  if (keyTokens.length !== 4) {
    return false
  }

  const [generatorId, discriminator, exportPath, path] = keyTokens

  if (discriminator !== 'index') {
    return false
  }

  return [generatorId, exportPath, path].every(
    token => typeof token === 'string' && token.length > 0
  )
}

/**
 * Type guard to check if a value is a valid ModelGeneratorKey.
 *
 * Validates that the argument is a string with the correct format:
 * `generatorId|refName` where both parts are non-empty strings.
 *
 * @param arg - Value to check
 * @returns True if the value is a valid ModelGeneratorKey
 *
 * @example
 * ```typescript
 * const key = 'zod-schemas|User|main';
 *
 * if (isModelGeneratorKey(key)) {
 *   // key is now typed as ModelGeneratorKey
 *   const obj = fromGeneratorKey(key);
 *   if (obj.type === 'model') {
 *     console.log(obj.generatorId); // 'zod-schemas'
 *     console.log(obj.ref.refName); // 'User'
 *     console.log(obj.variant);     // 'main'
 *   }
 * }
 * ```
 */
export const isModelGeneratorKey = (arg: unknown): arg is ModelGeneratorKey => {
  if (typeof arg !== 'string') {
    return false
  }

  const keyTokens = arg.split('|')

  if (keyTokens.length !== 3) {
    return false
  }

  const [generatorId, refName, variant] = keyTokens

  if (typeof generatorId !== 'string' || !generatorId.length) {
    return false
  }

  if (typeof refName !== 'string' || !refName.length) {
    return false
  }

  if (typeof variant !== 'string' || !variant.length) {
    return false
  }

  return true
}

/**
 * Type guard to check if a value is a valid GeneratorOnlyKey.
 *
 * Validates that the argument is a non-empty string. Generator-only keys
 * are simple strings containing just the generator ID.
 *
 * @param arg - Value to check
 * @returns True if the value is a valid GeneratorOnlyKey
 *
 * @example
 * ```typescript
 * const key = 'api-config';
 *
 * if (isGeneratorOnlyKey(key)) {
 *   // key is now typed as GeneratorOnlyKey
 *   const obj = fromGeneratorKey(key);
 *   console.log(obj.type);        // 'generator-only'
 *   console.log(obj.generatorId); // 'api-config'
 * }
 * ```
 */
export const isGeneratorOnlyKey = (arg: unknown): arg is GeneratorOnlyKey => {
  if (typeof arg !== 'string') {
    return false
  }

  return Boolean(arg.length)
}

/**
 * Extracts the generator ID from any type of GeneratorKey.
 *
 * This utility function parses the generator key to extract just the
 * generator identifier, regardless of the key type. For operation and
 * model keys, it extracts the first part before the pipe. For generator-only
 * keys, it returns the entire key since it's just the generator ID.
 *
 * @param generatorKey - Any type of generator key
 * @returns The generator ID string
 *
 * @example
 * ```typescript
 * import { toRefParts } from '@skmtc/core/refFns'
 *
 * const opKey = toOasOperationGeneratorKey({
 *   generatorId: 'api-client',
 *   path: '/users',
 *   method: 'get'
 * });
 * console.log(toGeneratorId(opKey)); // 'api-client'
 *
 * const modelKey = toModelGeneratorKey({
 *   generatorId: 'typescript-types',
 *   ref: toRefParts({ $ref: '#/components/schemas/User' }),
 *   variant: 'main'
 * });
 * console.log(toGeneratorId(modelKey)); // 'typescript-types'
 *
 * const globalKey = toGeneratorOnlyKey({
 *   generatorId: 'utilities'
 * });
 * console.log(toGeneratorId(globalKey)); // 'utilities'
 * ```
 */
export const toGeneratorId = (generatorKey: GeneratorKey): string => {
  if (isOasOperationGeneratorKey(generatorKey)) {
    return generatorKey.split('|')[0]
  }

  if (isWebhookGeneratorKey(generatorKey)) {
    return generatorKey.split('|')[0]
  }

  if (isIndexGeneratorKey(generatorKey)) {
    return generatorKey.split('|')[0]
  }

  if (isModelGeneratorKey(generatorKey)) {
    return generatorKey.split('|')[0]
  }

  return generatorKey
}

/**
 * Object representation of a parsed GeneratorKey.
 *
 * This discriminated union type represents the parsed components of any
 * generator key, making it easier to work with key data in a structured way.
 * The `type` field discriminates between the three key types.
 */
export type GeneratorKeyObject =
  | {
      /** Discriminator for OAS operation generator keys */
      type: 'oasOperation'
      /** Generator identifier */
      generatorId: string
      /** API path */
      path: string
      /** HTTP method */
      method: Method
      /** Operation variant name */
      variant: string
    }
  | {
      /** Discriminator for webhook generator keys */
      type: 'webhook'
      /** Generator identifier */
      generatorId: string
      /** Webhook name (the `webhooks` map key — NOT a URL path) */
      name: string
      /** HTTP method */
      method: Method
      /** Webhook variant name */
      variant: string
    }
  | {
      /** Discriminator for Index generator keys */
      type: 'index'
      /** Generator identifier */
      generatorId: string
      /** The file the Index is in */
      exportPath: string
      /** The identifier names that lead to the Index, its own name last */
      path: string[]
    }
  | {
      /** Discriminator for model generator keys */
      type: 'model'
      /** Generator identifier */
      generatorId: string
      /** The model's ref: a component's, or a ref into the document's content */
      ref: RefParts
      /** Model variant name */
      variant: string
    }
  | {
      /** Discriminator for generator-only keys */
      type: 'generator-only'
      /** Generator identifier */
      generatorId: string
    }

/**
 * Parses a GeneratorKey into its structured object representation.
 *
 * This function decomposes any generator key into a structured object
 * with discriminated union types, making it easier to work with the
 * key components in a type-safe manner.
 *
 * @param generatorKey - Any type of generator key to parse
 * @returns Parsed generator key object with discriminated type
 *
 * @example Operation key parsing
 * ```typescript
 * const opKey = 'api-client|/users/{id}|get' as OasOperationGeneratorKey;
 * const parsed = fromGeneratorKey(opKey);
 *
 * if (parsed.type === 'oasOperation') {
 *   console.log(parsed.generatorId); // 'api-client'
 *   console.log(parsed.path);        // '/users/{id}'
 *   console.log(parsed.method);      // 'get'
 * }
 * ```
 *
 * @example Model key parsing
 * ```typescript
 * const modelKey = 'zod-schemas|User|main' as ModelGeneratorKey;
 * const parsed = fromGeneratorKey(modelKey);
 *
 * if (parsed.type === 'model') {
 *   console.log(parsed.generatorId); // 'zod-schemas'
 *   console.log(parsed.ref.refName); // 'User'
 *   console.log(parsed.variant);     // 'main'
 * }
 * ```
 *
 * @example Generator-only key parsing
 * ```typescript
 * const globalKey = 'utilities' as GeneratorOnlyKey;
 * const parsed = fromGeneratorKey(globalKey);
 *
 * if (parsed.type === 'generator-only') {
 *   console.log(parsed.generatorId); // 'utilities'
 * }
 * ```
 */
export const fromGeneratorKey = (generatorKey: GeneratorKey): GeneratorKeyObject => {
  if (isOasOperationGeneratorKey(generatorKey)) {
    const [generatorId, path, method, variant] = generatorKey.split('|')
    return { type: 'oasOperation', generatorId, path, method: method as Method, variant }
  }

  if (isWebhookGeneratorKey(generatorKey)) {
    const [generatorId, _webhook, name, method, variant] = generatorKey.split('|')
    return { type: 'webhook', generatorId, name, method: method as Method, variant }
  }

  if (isIndexGeneratorKey(generatorKey)) {
    const [generatorId, _index, exportPath, path] = generatorKey.split('|')
    return {
      type: 'index',
      generatorId,
      exportPath: unescapeKeySegment(exportPath),
      path: path.split('.').map(fromPathStep)
    }
  }

  if (isModelGeneratorKey(generatorKey)) {
    const [generatorId, modelKey, variant] = generatorKey.split('|')
    return { type: 'model', generatorId, ref: fromModelKey(isPointerKey(modelKey) ? unescapeKeySegment(modelKey) : modelKey), variant }
  }

  return { type: 'generator-only', generatorId: generatorKey }
}
