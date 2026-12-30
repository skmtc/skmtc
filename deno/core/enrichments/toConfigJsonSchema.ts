/**
 * @fileoverview The JSON Schema of one project's `skmtc.config.json`.
 *
 * The schema is for one stack and one API document. It is one Valibot schema,
 * converted once: `skmtcClientConfig`, the schema that reads the file, with
 * `settings.enrichments`, `settings.include` and `settings.skip` made
 * narrower. Two things say how:
 *
 *  - `toEnrichmentSchema` of each generator, which says what it takes, and
 *  - the supported subjects (`toSupportedSubjects`), which say where: the
 *    operations, webhooks and models that the generator supports.
 *
 * The schema can give an error that a run does not give, in two cases that a
 * generator must not make: an `isSupported` that reads the enrichments, and an
 * insert of a peer's projection for a subject that the peer does not support.
 *
 * @module toConfigJsonSchema
 */

import type { JsonSchema, OverrideSchemaContext } from '@valibot/to-json-schema'
import * as v from 'valibot'
import { clientSettings, skmtcClientConfig } from '@/types/Settings.ts'
import { GENERATOR_ENRICHMENT_KEY, STACK_ENRICHMENT_KEY } from '@/types/Enrichments.ts'
import { DEFAULT_VARIANT, variantNameRegex } from '@/types/Variant.ts'
import type { GeneratorSupport, SupportedSubjects } from '@/types/SupportedSubjects.ts'
import { isOmittedMember, type EnrichmentSource } from '@/enrichments/toEnrichmentDescriptor.ts'
import { toInputJsonSchema } from '@/enrichments/toInputJsonSchema.ts'
import {
  isEntriesRecord,
  isValibotSchema,
  unwrap,
  type ValibotSchemaShape
} from '@/enrichments/valibotShape.ts'

type Entries = Record<string, v.GenericSchema>

/** The JSON Schema of a config, as plain JSON. */
export type ConfigJsonSchema = JsonSchema

export type ConfigJsonSchemaArgs = {
  /** The entry of each generator of the stack. */
  generators: EnrichmentSource[]
  /** The subjects that each generator supports in the API document. */
  subjects: SupportedSubjects
}

/** The three enrichment scopes of a generator. One that it does not declare is absent. */
type EnrichmentScopes = {
  subject?: v.GenericSchema
  generator?: v.GenericSchema
  stack?: v.GenericSchema
}

/** What the config schema needs to know about one generator. */
type StackGenerator = {
  id: string
  /** `undefined` for a generator that the supported subjects do not name. */
  support: GeneratorSupport | undefined
  scopes: EnrichmentScopes
  /** The variants of one subject. `undefined` for a generator with no subject scope. */
  variants: v.GenericSchema | undefined
}

type SubjectKeysArgs = {
  support: GeneratorSupport | undefined
  /** The schema at the end of each subject key. */
  leaf: v.GenericSchema
}

type SubjectsArgs = SubjectKeysArgs & {
  /** Keys beside the subjects, such as `_generator`. */
  others?: Entries
}

type MethodSubject = {
  key: string
  method: string
}

const umbrellaTypes = new Set(['object', 'strict_object', 'loose_object'])

/** The key of a model that is not a component: a pointer into the document. */
const POINTER_PREFIX = '#/'
const pointerKey = v.pipe(v.string(), v.startsWith(POINTER_PREFIX))

const variantList = v.array(v.string())

/** The members of an object schema that is declared as a plain `GenericSchema`. */
const toEntries = ({ entries }: ValibotSchemaShape): Entries => (isEntriesRecord(entries) ? entries : {})

/** `schema`, or one that takes any value when the converter cannot read it, so that one generator does not stop the others. */
const toConvertible = (schema: v.GenericSchema): v.GenericSchema => {
  try {
    toInputJsonSchema(schema)
    return schema
  } catch {
    return v.unknown()
  }
}

const toScope = (schema: v.GenericSchema | undefined): v.GenericSchema | undefined =>
  schema === undefined || isOmittedMember(schema) ? undefined : toConvertible(schema)

const toScopes = ({ toEnrichmentSchema }: EnrichmentSource): EnrichmentScopes => {
  const umbrella = toEnrichmentSchema?.()

  if (!isValibotSchema(umbrella)) return {}

  const { inner } = unwrap(umbrella)

  // A generator that declares no enrichments at all.
  if (inner.type === 'undefined') return {}

  // An umbrella that is not a plain object (`v.intersect`, `v.objectWithRest`,
  // `v.lazy`) has scopes that cannot be read here. A run reads them, so each
  // takes any value: "cannot read" must not become "takes nothing".
  if (!umbrellaTypes.has(inner.type) || !isEntriesRecord(inner.entries)) {
    return { subject: v.unknown(), generator: v.unknown(), stack: v.unknown() }
  }

  const { subject, generator, stack } = inner.entries

  return { subject: toScope(subject), generator: toScope(generator), stack: toScope(stack) }
}

/** A key that is a variant name: a JSON Schema has it as `propertyNames`. */
const variantName = v.pipe(v.string(), v.regex(variantNameRegex))

/**
 * The variants of one subject. The user names them, so each key takes the
 * same leaf. A run reads a subject with no variants (`{}`) as `main` alone,
 * and refuses a subject that has variants and no `main`, or a key that is
 * not a variant name.
 */
const toVariants = (subject: v.GenericSchema): v.GenericSchema =>
  v.union([
    v.strictObject({}),
    v.intersect([
      // The scope is often a `v.optional`, which would make `main` optional too. A union is not.
      v.looseObject({ [DEFAULT_VARIANT]: v.union([subject]) }),
      v.record(variantName, subject)
    ])
  ])

const toStackGenerator = (source: EnrichmentSource, subjects: SupportedSubjects): StackGenerator => {
  const scopes = toScopes(source)

  return {
    id: source.id,
    support: subjects[source.id],
    scopes,
    variants: scopes.subject && toVariants(scopes.subject)
  }
}

/** One key for each path or webhook name, with its methods under it. */
const toMethodKeys = (subjects: MethodSubject[], leaf: v.GenericSchema): Entries =>
  Object.fromEntries(
    [...Map.groupBy(subjects, ({ key }) => key)].map(([key, group]) => {
      const methods = group.map(({ method }) => [method, v.optional(leaf)] as const)

      return [key, v.optional(v.strictObject(Object.fromEntries(methods)))]
    })
  )

const toSubjectKeys = ({ support, leaf }: SubjectKeysArgs): Entries => {
  if (support === undefined) return {}

  switch (support.type) {
    case 'model':
      return Object.fromEntries(support.models.map(refName => [refName, v.optional(leaf)]))
    case 'oasOperation':
      return toMethodKeys(
        support.operations.map(({ path, method }) => ({ key: path, method })),
        leaf
      )
    case 'webhook':
      return toMethodKeys(
        support.webhooks.map(({ name, method }) => ({ key: name, method })),
        leaf
      )
    default: {
      const _exhaustive: never = support
      throw new Error(`Invalid generator support: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/**
 * The subjects of one generator, and no other key. A model generator also
 * takes a pointer into the document as a key, for a schema that is not a
 * component. The supported subjects do not list those.
 */
const toSubjects = ({ support, leaf, others = {} }: SubjectsArgs): v.GenericSchema => {
  const entries = { ...others, ...toSubjectKeys({ support, leaf }) }

  return support?.type === 'model'
    ? v.objectWithRest(entries, v.record(pointerKey, leaf))
    : v.strictObject(entries)
}

/**
 * Valibot cannot say "each other key that starts with `#/`", and JSON Schema
 * can. `toSubjects` writes it as a rest of `v.record(pointerKey, leaf)`, which
 * no generator can write, and this turns that rest into `patternProperties`.
 */
const toPointerKeys = ({ valibotSchema, jsonSchema }: OverrideSchemaContext): JsonSchema | undefined => {
  const { rest }: ValibotSchemaShape = valibotSchema
  const { additionalProperties: pointers } = jsonSchema

  if (!isValibotSchema(rest) || rest.key !== pointerKey || typeof pointers !== 'object') return undefined

  return {
    ...jsonSchema,
    additionalProperties: false,
    patternProperties: { [`^${POINTER_PREFIX}`]: pointers.additionalProperties ?? true }
  }
}

/** `enrichments[id]`: the subjects of the generator, and its `_generator` leaf. */
const toGeneratorSlot = ({ support, scopes, variants }: StackGenerator): v.GenericSchema => {
  const others: Entries = scopes.generator ? { [GENERATOR_ENRICHMENT_KEY]: v.optional(scopes.generator) } : {}

  // A generator with no subject scope takes nothing under a subject.
  return variants ? toSubjects({ support, leaf: variants, others }) : v.strictObject(others)
}

/** `settings.enrichments`: one key for each generator of the stack, and `_stack`. */
const toEnrichments = (generators: StackGenerator[]): v.GenericSchema => {
  // Each generator reads the part of the one leaf that its own schema names,
  // so the leaf must fit all of them.
  const stacks = generators.flatMap(({ scopes }) => scopes.stack ?? [])
  const stack: Entries = stacks.length > 0 ? { [STACK_ENRICHMENT_KEY]: v.optional(v.intersect(stacks)) } : {}

  return v.strictObject({
    ...stack,
    ...Object.fromEntries(
      generators.map(generator => [generator.id, v.optional(toGeneratorSlot(generator))])
    )
  })
}

/**
 * `settings.include` or `settings.skip`. Each item is the id of a generator,
 * or its subjects, each with a list of variants.
 */
const toSelection = (generators: StackGenerator[]): v.GenericSchema => {
  const ids = generators.map(({ id }) => id)
  const subjects = generators.map(
    ({ id, support }) => [id, v.optional(toSubjects({ support, leaf: variantList }))] as const
  )

  return v.array(
    v.union([
      // An `enum` with no values is not a valid JSON Schema.
      ids.length > 0 ? v.picklist(ids) : v.string(),
      v.strictObject(Object.fromEntries(subjects))
    ])
  )
}

/** The schemas that the config schema names once and points at: without them each subject would repeat its leaf. */
const toDefinitions = (generators: StackGenerator[]): Entries =>
  Object.fromEntries(
    generators
      .flatMap(({ id, scopes, variants }) =>
        Object.entries({ ...scopes, variants }).map(([name, schema]) => ({ name: `${id}.${name}`, schema }))
      )
      .flatMap(({ name, schema }) => (schema === undefined ? [] : [[name, schema] as const]))
  )

/**
 * The JSON Schema of the `skmtc.config.json` of a project with this stack and
 * this API document.
 *
 * A key for a generator, a path, a method or a model that is not there is an
 * error. Variant names are the user's: each key that is a variant name is
 * accepted ({@link variantNameRegex}).
 */
export const toConfigJsonSchema = ({ generators: sources, subjects }: ConfigJsonSchemaArgs): ConfigJsonSchema => {
  const generators = sources.map(source => toStackGenerator(source, subjects))
  const selection = v.optional(toSelection(generators))

  const config = v.object({
    ...toEntries(skmtcClientConfig),
    settings: v.object({
      ...toEntries(clientSettings),
      enrichments: v.optional(toEnrichments(generators)),
      include: selection,
      skip: selection
    })
  })

  return toInputJsonSchema(config, {
    definitions: { variantList, ...toDefinitions(generators) },
    overrideSchema: toPointerKeys
  })
}
