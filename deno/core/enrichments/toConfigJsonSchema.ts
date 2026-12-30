/**
 * @fileoverview The JSON Schema of one project's `skmtc.config.json`.
 *
 * The schema is for one stack and one API document. It is made from two
 * results of the `DESCRIBE` pass:
 *
 *  - the JSON Schemas of each generator's enrichments
 *    (`toEnrichmentJsonSchemas`), which say what a generator takes, and
 *  - the supported subjects (`toSupportedSubjects`), which say where: the
 *    operations, webhooks and models that the generator supports.
 *
 * The rest of the config (`source`, `settings.basePath`, ...) comes from
 * `skmtcClientConfig`, the schema that reads the file.
 *
 * The subject keys of a generator are the subjects that its `isSupported`
 * accepts: the schema shows what each generator takes. Two things that a
 * generator must not do can thus give an error that a run does not give: an
 * `isSupported` that reads the enrichments, and an insert of a peer's
 * projection for a subject that the peer does not support.
 *
 * In the settings of a generator, a rule that JSON Schema cannot say is left
 * out (see `toJsonSchemaNode`), so that the schema does not refuse a value
 * that a run accepts.
 *
 * It does not read the config. A subject or a generator that the stack and
 * the document do not have is thus an error in the schema, whatever the
 * config says.
 *
 * @module toConfigJsonSchema
 */

import { skmtcClientConfig } from '@/types/Settings.ts'
import { GENERATOR_ENRICHMENT_KEY, STACK_ENRICHMENT_KEY } from '@/types/Enrichments.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import type { GeneratorSupport, SupportedSubjects } from '@/types/SupportedSubjects.ts'
import {
  isJsonSchemaNode,
  toJsonSchemaNode,
  type EnrichmentJsonSchemas,
  type JsonSchemaNode
} from '@/enrichments/toEnrichmentJsonSchemas.ts'

/** The dialect of the schema. Editors read draft-07, which has `definitions`. */
const DIALECT = 'http://json-schema.org/draft-07/schema#'

/** The key of a model that is not a component: a pointer into the document. */
const POINTER_KEY_PATTERN = '^#/'

const VARIANT_LIST = 'variantList'

/** Where the converter puts the schemas that a recursive schema (`v.lazy`) names. */
const LOCAL_DEFINITIONS = '$defs'
const LOCAL_REF_PREFIX = `#/${LOCAL_DEFINITIONS}/`

export type ConfigJsonSchemaArgs = {
  /** The enrichments of each generator of the stack, from the `DESCRIBE` pass. */
  enrichmentSchemas: EnrichmentJsonSchemas[]
  /** The subjects that each generator supports in the API document. */
  subjects: SupportedSubjects
}

/** What says how one group of subject keys is written. */
type SubjectKeysArgs = {
  /** `undefined` for a generator that the supported subjects do not name. */
  support: GeneratorSupport | undefined
  /** The schema at the end of each subject key. */
  leaf: JsonSchemaNode
}

type GeneratorSlotArgs = {
  schemas: EnrichmentJsonSchemas
  support: GeneratorSupport | undefined
}

/** One scope of a generator, ready for the config schema: see `toScopeDefinitions`. */
type ScopeDefinitionsArgs = {
  /** The name of the scope's definition, such as `@acme/gen-form.subject`. */
  name: string
  /** `undefined` for a scope that the generator does not declare. */
  schema: JsonSchemaNode | undefined
}

const toNode = (value: JsonValue | undefined): JsonSchemaNode =>
  isJsonSchemaNode(value) ? value : {}

/** The name of a definition, as a `$ref`: `~` and `/` are escaped, as a JSON Pointer has them. */
const toRef = (name: string): JsonSchemaNode => ({
  $ref: `#/definitions/${name.replaceAll('~', '~0').replaceAll('/', '~1')}`
})

const toSubjectName = (generator: string): string => `${generator}.subject`
const toVariantsName = (generator: string): string => `${generator}.variants`
const toGeneratorName = (generator: string): string => `${generator}.generator`
const toStackName = (generator: string): string => `${generator}.stack`

/** An object with exactly these keys. */
const toClosedObject = (properties: Record<string, JsonSchemaNode>): JsonSchemaNode => ({
  type: 'object',
  properties,
  additionalProperties: false
})

/** Groups `[key, value]` pairs by key, in the order that each key first comes. */
const groupByKey = (pairs: [string, string][]): Map<string, string[]> =>
  pairs.reduce((groups, [key, value]) => {
    groups.set(key, [...(groups.get(key) ?? []), value])
    return groups
  }, new Map<string, string[]>())

const toMethodsObject = (methods: string[], leaf: JsonSchemaNode): JsonSchemaNode =>
  toClosedObject(Object.fromEntries(methods.map(method => [method, leaf])))

/** One key for each first item of the pairs, with its second items as methods under it. */
const toMethodKeys = (
  pairs: [string, string][],
  leaf: JsonSchemaNode
): Record<string, JsonSchemaNode> =>
  Object.fromEntries(
    [...groupByKey(pairs)].map(([key, methods]) => [key, toMethodsObject(methods, leaf)])
  )

/**
 * The subject keys of one generator, as the members of an object schema. A
 * model generator has one key for each model. An operation generator has one
 * key for each path, with its methods under it. A webhook generator has one
 * key for each webhook name, with its methods under it. `leaf` is the schema
 * at the end.
 */
const toSubjectKeys = ({ support, leaf }: SubjectKeysArgs): Record<string, JsonSchemaNode> => {
  if (support === undefined) return {}

  switch (support.type) {
    case 'model':
      return Object.fromEntries(support.models.map(refName => [refName, leaf]))
    case 'oasOperation':
      return toMethodKeys(
        support.operations.map(({ path, method }) => [path, method]),
        leaf
      )
    case 'webhook':
      return toMethodKeys(
        support.webhooks.map(({ name, method }) => [name, method]),
        leaf
      )
    default: {
      const _exhaustive: never = support
      throw new Error(`Invalid generator support: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/**
 * A model generator also takes a pointer into the document as a key, for a
 * schema that is not a component. The supported subjects do not list those,
 * so a key that starts with `#/` is not checked against them.
 */
const toPointerKeys = (
  support: GeneratorSupport | undefined,
  leaf: JsonSchemaNode
): JsonSchemaNode => {
  if (support?.type !== 'model') return {}

  return { patternProperties: { [POINTER_KEY_PATTERN]: leaf } }
}

/** The `_generator` key of a generator that declares that scope, and no key for one that does not. */
const toGeneratorKey = ({ generator, scopes }: EnrichmentJsonSchemas): Record<string, JsonSchemaNode> => {
  if (scopes.generator === undefined) return {}

  return { [GENERATOR_ENRICHMENT_KEY]: toRef(toGeneratorName(generator)) }
}

/** `enrichments[id]`: the subjects of the generator, and its `_generator` leaf. */
const toGeneratorSlot = ({ schemas, support }: GeneratorSlotArgs): JsonSchemaNode => {
  const { generator, scopes } = schemas
  const generatorKey = toGeneratorKey(schemas)

  // A generator with no subject scope takes nothing under a subject.
  if (scopes.subject === undefined) {
    return toClosedObject(generatorKey)
  }

  const leaf = toRef(toVariantsName(generator))

  return {
    ...toClosedObject({
      ...generatorKey,
      ...toSubjectKeys({ support, leaf })
    }),
    ...toPointerKeys(support, leaf)
  }
}

/**
 * `enrichments._stack`. Each generator reads the part of the one leaf that
 * its own schema names, so the leaf must fit all of them.
 */
const toStackKey = (enrichmentSchemas: EnrichmentJsonSchemas[]): Record<string, JsonSchemaNode> => {
  const stacks = enrichmentSchemas
    .filter(({ scopes }) => scopes.stack !== undefined)
    .map(({ generator }) => toRef(toStackName(generator)))

  if (stacks.length === 0) return {}

  if (stacks.length === 1) return { [STACK_ENRICHMENT_KEY]: stacks[0] }

  return { [STACK_ENRICHMENT_KEY]: { allOf: stacks } }
}

/** `settings.enrichments`: one key for each generator of the stack, and `_stack`. */
const toEnrichmentsSchema = ({ enrichmentSchemas, subjects }: ConfigJsonSchemaArgs): JsonSchemaNode =>
  toClosedObject({
    ...toStackKey(enrichmentSchemas),
    ...Object.fromEntries(
      enrichmentSchemas.map(schemas => [
        schemas.generator,
        toGeneratorSlot({ schemas, support: subjects[schemas.generator] })
      ])
    )
  })

/**
 * The id of a generator of the stack. An `enum` with no values is not a valid
 * schema, so a stack with no generators takes any text.
 */
const toGeneratorIdSchema = (generators: string[]): JsonSchemaNode => {
  if (generators.length === 0) return { type: 'string' }

  return { type: 'string', enum: generators }
}

/** The subjects of one generator in `settings.include` or `settings.skip`. */
const toSelectionSubjects = ({ support, leaf }: SubjectKeysArgs): JsonSchemaNode => ({
  ...toClosedObject(toSubjectKeys({ support, leaf })),
  ...toPointerKeys(support, leaf)
})

/**
 * One item of `settings.include` or `settings.skip`: the id of a generator,
 * or its subjects, each with a list of variants.
 */
const toSelectionItem = ({ enrichmentSchemas, subjects }: ConfigJsonSchemaArgs): JsonSchemaNode => {
  const leaf = toRef(VARIANT_LIST)

  return {
    anyOf: [
      toGeneratorIdSchema(enrichmentSchemas.map(({ generator }) => generator)),
      toClosedObject(
        Object.fromEntries(
          enrichmentSchemas.map(({ generator }) => [
            generator,
            toSelectionSubjects({ support: subjects[generator], leaf })
          ])
        )
      )
    ]
  }
}

/** Each `$ref` of `value` through `toTarget`, at any depth. */
const mapRefs = (value: JsonValue, toTarget: (ref: string) => string): JsonValue => {
  if (Array.isArray(value)) return value.map(item => mapRefs(item, toTarget))

  if (typeof value !== 'object' || value === null) return value

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === '$ref' && typeof item === 'string' ? toTarget(item) : mapRefs(item, toTarget)
    ])
  )
}

/**
 * The definitions of one scope. A recursive schema (`v.lazy`) comes from the
 * converter with its own `$defs`, and references into them from its root
 * (`#/$defs/0`). In the config schema the scope is not at the root, so those
 * references would point at nothing. Each of its definitions gets a name
 * under the scope's (`@acme/gen-form.subject.0`), and each reference follows.
 */
const toScopeDefinitions = ({ name, schema }: ScopeDefinitionsArgs): Record<string, JsonSchemaNode> => {
  if (schema === undefined) return {}

  const { [LOCAL_DEFINITIONS]: local, ...rest } = schema

  const toTarget = (ref: string): string => {
    if (!ref.startsWith(LOCAL_REF_PREFIX)) return ref

    const target = toRef(`${name}.${ref.slice(LOCAL_REF_PREFIX.length)}`).$ref

    return typeof target === 'string' ? target : ref
  }

  return Object.fromEntries(
    [
      [name, rest] as const,
      ...Object.entries(toNode(local)).map(([key, value]) => [`${name}.${key}`, value] as const)
    ].map(([key, value]) => [key, toNode(mapRefs(value, toTarget))])
  )
}

/**
 * The variants of one subject of a generator that has a subject scope. The
 * user names the variants, so each key takes the same leaf. A run reads a
 * subject with no variants (`{}`) as `main` alone, and refuses a subject that
 * has variants and no `main`. So `main` is needed only when there is a key.
 */
const toVariantsDefinition = ({
  generator,
  scopes
}: EnrichmentJsonSchemas): Record<string, JsonSchemaNode> => {
  if (scopes.subject === undefined) return {}

  const leaf = toRef(toSubjectName(generator))

  return {
    [toVariantsName(generator)]: {
      type: 'object',
      properties: { [DEFAULT_VARIANT]: leaf },
      additionalProperties: leaf,
      anyOf: [
        { maxProperties: 0 },
        // `properties` beside `required`: a validator in strict mode asks for it.
        { properties: { [DEFAULT_VARIANT]: true }, required: [DEFAULT_VARIANT] }
      ]
    }
  }
}

/** The definitions that the enrichments of one generator point at. */
const toGeneratorDefinitions = (schemas: EnrichmentJsonSchemas): Record<string, JsonSchemaNode> => {
  const { generator, scopes } = schemas

  return {
    ...toScopeDefinitions({ name: toSubjectName(generator), schema: scopes.subject }),
    ...toVariantsDefinition(schemas),
    ...toScopeDefinitions({ name: toGeneratorName(generator), schema: scopes.generator }),
    ...toScopeDefinitions({ name: toStackName(generator), schema: scopes.stack })
  }
}

/**
 * The JSON Schema of the `skmtc.config.json` of a project with this stack and
 * this API document.
 *
 * `settings.enrichments`, `settings.include` and `settings.skip` name the
 * generators of the stack and the subjects that each supports. The leaf of a
 * subject is the generator's own schema. A key for a generator, a path, a
 * method or a model that is not there is an error. Variant names are the
 * user's, so they are open.
 */
export const toConfigJsonSchema = (args: ConfigJsonSchemaArgs): JsonSchemaNode => {
  const base = toJsonSchemaNode(skmtcClientConfig)
  const baseProperties = toNode(base.properties)
  const settings = toNode(baseProperties.settings)
  const selection: JsonSchemaNode = { type: 'array', items: toSelectionItem(args) }

  return {
    $schema: DIALECT,
    ...base,
    properties: {
      $schema: { type: 'string' },
      ...baseProperties,
      settings: {
        ...settings,
        properties: {
          ...toNode(settings.properties),
          enrichments: toEnrichmentsSchema(args),
          include: selection,
          skip: selection
        }
      }
    },
    definitions: {
      [VARIANT_LIST]: { type: 'array', items: { type: 'string' } },
      ...Object.fromEntries(
        args.enrichmentSchemas.flatMap(schemas => Object.entries(toGeneratorDefinitions(schemas)))
      )
    }
  }
}
