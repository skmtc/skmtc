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

export type ConfigJsonSchemaArgs = {
  /** The enrichments of each generator of the stack, from the `DESCRIBE` pass. */
  enrichmentSchemas: EnrichmentJsonSchemas[]
  /** The subjects that each generator supports in the API document. */
  subjects: SupportedSubjects
}

/** What says how one group of subject keys is written: the schema of each key's value. */
type SubjectKeysArgs = {
  support: GeneratorSupport | undefined
  /** The schema at the end of each subject key. */
  leaf: JsonSchemaNode
}

type GeneratorSlotArgs = {
  schemas: EnrichmentJsonSchemas
  support: GeneratorSupport | undefined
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

/**
 * The subject keys of one generator, as an object schema. A model generator
 * has one key for each model. An operation generator has one key for each
 * path, with its methods under it. A webhook generator has one key for each
 * webhook name, with its methods under it. `leaf` is the schema at the end.
 */
const toSubjectKeys = ({ support, leaf }: SubjectKeysArgs): Record<string, JsonSchemaNode> => {
  if (support === undefined) return {}

  switch (support.type) {
    case 'model':
      return Object.fromEntries(support.models.map(refName => [refName, leaf]))
    case 'oasOperation': {
      const byPath = groupByKey(support.operations.map(({ path, method }) => [path, method]))

      return Object.fromEntries(
        [...byPath].map(([path, methods]) => [path, toMethodsObject(methods, leaf)])
      )
    }
    case 'webhook': {
      const byName = groupByKey(support.webhooks.map(({ name, method }) => [name, method]))

      return Object.fromEntries(
        [...byName].map(([name, methods]) => [name, toMethodsObject(methods, leaf)])
      )
    }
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
): JsonSchemaNode =>
  support?.type === 'model' ? { patternProperties: { [POINTER_KEY_PATTERN]: leaf } } : {}

/** `enrichments[id]`: the subjects of the generator, and its `_generator` leaf. */
const toGeneratorSlot = ({ schemas, support }: GeneratorSlotArgs): JsonSchemaNode => {
  const { generator, scopes } = schemas
  const leaf = toRef(toVariantsName(generator))
  const hasSubject = scopes.subject !== undefined

  return {
    ...toClosedObject({
      ...(scopes.generator ? { [GENERATOR_ENRICHMENT_KEY]: toRef(toGeneratorName(generator)) } : {}),
      ...(hasSubject ? toSubjectKeys({ support, leaf }) : {})
    }),
    ...(hasSubject ? toPointerKeys(support, leaf) : {})
  }
}

/**
 * `enrichments._stack`. Each generator reads the part of the one leaf that
 * its own schema names, so the leaf must fit all of them.
 */
const toStackSchema = (enrichmentSchemas: EnrichmentJsonSchemas[]): JsonSchemaNode | undefined => {
  const stacks = enrichmentSchemas.flatMap(({ scopes }) => (scopes.stack ? [scopes.stack] : []))

  if (stacks.length === 0) return undefined

  return stacks.length === 1 ? stacks[0] : { allOf: stacks }
}

/** `settings.enrichments`: one key for each generator of the stack, and `_stack`. */
const toEnrichmentsSchema = ({ enrichmentSchemas, subjects }: ConfigJsonSchemaArgs): JsonSchemaNode => {
  const stack = toStackSchema(enrichmentSchemas)

  return toClosedObject({
    ...(stack ? { [STACK_ENRICHMENT_KEY]: stack } : {}),
    ...Object.fromEntries(
      enrichmentSchemas.map(schemas => [
        schemas.generator,
        toGeneratorSlot({ schemas, support: subjects[schemas.generator] })
      ])
    )
  })
}

/**
 * One item of `settings.include` or `settings.skip`: the id of a generator,
 * or its subjects, each with a list of variants.
 */
const toSelectionItem = ({ enrichmentSchemas, subjects }: ConfigJsonSchemaArgs): JsonSchemaNode => {
  const leaf = toRef(VARIANT_LIST)

  return {
    anyOf: [
      { type: 'string', enum: enrichmentSchemas.map(({ generator }) => generator) },
      toClosedObject(
        Object.fromEntries(
          enrichmentSchemas.map(({ generator }) => {
            const support = subjects[generator]

            return [
              generator,
              { ...toClosedObject(toSubjectKeys({ support, leaf })), ...toPointerKeys(support, leaf) }
            ]
          })
        )
      )
    ]
  }
}

/** The definitions that the enrichments of one generator point at. */
const toGeneratorDefinitions = ({
  generator,
  scopes
}: EnrichmentJsonSchemas): Record<string, JsonSchemaNode> => ({
  ...(scopes.subject
    ? {
        [toSubjectName(generator)]: scopes.subject,
        // The user names the variants, so each other key takes the same leaf.
        [toVariantsName(generator)]: {
          type: 'object',
          properties: { [DEFAULT_VARIANT]: toRef(toSubjectName(generator)) },
          additionalProperties: toRef(toSubjectName(generator))
        }
      }
    : {}),
  ...(scopes.generator ? { [toGeneratorName(generator)]: scopes.generator } : {})
})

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
