/**
 * H1 gate for the `skmtc-lang-kotlin` skill (notes/skills-tools):
 * the skill's worked example — a kotlinx-serialization data class — run
 * through the real engine using EXACTLY the call shapes the skill
 * teaches, pinned byte-for-byte against the rendered output the skill
 * promises. If this test fails, fix the SKILL (or the skill's claim),
 * not the test's expectations, unless the lang API itself moved.
 *
 * Call shapes under test (skill §6/§8):
 * - `KtAnnotation` object-args, self-registering its import via
 *   `packageName` + `destinationPath`
 * - `sanitize(camelCase(key), { type: 'identifier' })` + the `name` vs
 *   wire-key comparison deciding `@SerialName`
 * - `KtParameterList` entries with `defaultValue: 'null'` for optionals,
 *   the type expression owning the single `?`
 * - the mirrored `annotations` / `description` protocol getters on the
 *   projection wrapper (the Driver wraps the PROJECTION as the value)
 * - head+value: `data-class` identifier head + parameter-list value
 */
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { GenerateContext, OasDocument, camelCase, capitalize, emptyEnrichmentSchema, toModelEntry, toSchemaComponentRef } from '@skmtc/core'
import type { GeneratorEntry, GeneratorsMapContainer } from '@skmtc/core'
import type {
  Enrichments,
  GenerateContextType,
  ModelProjectionConstructorArgs,
  RefName
} from '@skmtc/core'
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import * as log from 'jsr:@std/log@0.224/logger'
import { assertEquals } from '@std/assert/equals'
import { KtAnnotation } from './KtAnnotation.ts'
import { KtParameterList } from './KtParameterList.ts'
import type { KtParameterArgs } from './KtParameterList.ts'
import { KtSnippet } from './KtSnippet.ts'
import { createDataClass } from './createIdentifier.ts'
import { sanitize } from './sanitize.ts'
import { toKtModelProjectionBase } from './toKtModelProjectionBase.ts'

/**
 * The stack of this test: one entry, which transforms nothing, for the
 * generator whose projections the test inserts. The engine reads a
 * generator's enrichments with the schema of its entry.
 */
const toStackOf = (id: string) => {
  const stack: Record<string, GeneratorEntry<unknown>> = {
    [id]: toModelEntry({ id, toEnrichmentSchema: () => emptyEnrichmentSchema, transform: () => {} })
  }

  // The run asks for the map once for each enrichment type its caller
  // names. One test stack serves them all, so the type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}

const toGenerateContext = (): GenerateContextType => {
  return new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings: undefined,
    logger: new log.Logger('test', 'ERROR'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf('@skill/lang-kotlin-example')
  })
}

/** The wire-format properties of the skill's example schema. */
const WIRE_PROPERTIES: ReadonlyArray<{ key: string; type: string; required: boolean }> = [
  { key: 'user_id', type: 'String', required: true },
  { key: 'name', type: 'String', required: true },
  { key: 'email', type: 'String?', required: false }
]

type ExampleValueArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
}

/** The value object, built with the skill §8 per-property loop verbatim. */
class ExampleDataClassValue extends KtSnippet {
  annotations: KtAnnotation[]
  description: Maybe<string> = nothing
  parameterList: KtParameterList

  constructor({ context, destinationPath }: ExampleValueArgs) {
    super({ context })

    this.annotations = [
      new KtAnnotation({
        context,
        destinationPath,
        name: 'Serializable',
        target: nothing,
        packageName: new Present('kotlinx.serialization')
      })
    ]

    const parameters: KtParameterArgs[] = WIRE_PROPERTIES.map(({ key, type, required }) => {
      const propertyName = sanitize(camelCase(key), { type: 'identifier' })
      const annotations: KtAnnotation[] = []

      if (propertyName.name !== key) {
        annotations.push(
          new KtAnnotation({
            context,
            destinationPath,
            name: 'SerialName',
            target: nothing,
            packageName: new Present('kotlinx.serialization'),
            args: [`"${key}"`]
          })
        )
      }

      return {
        name: propertyName.toString(),
        type,
        defaultValue: required ? nothing : new Present('null'),
        visibility: nothing,
        annotations
      }
    })

    this.parameterList = new KtParameterList(parameters)
  }

  override toString(): string {
    return `${this.parameterList}`
  }
}

const ExampleBase = toKtModelProjectionBase<Enrichments>({
  id: '@skill/lang-kotlin-example',
  toIdentifierName: ({ ref }) => capitalize(camelCase(ref.refName)),
  toIdentifierType: () => ({ type: 'data-class' }),
  toExportPath: ({ ref, toWorkspacePath }) =>
    toWorkspacePath(`@/com/example/api/${capitalize(camelCase(ref.refName))}.generated.kt`)
})

class ExampleProjection extends ExampleBase {
  value: ExampleDataClassValue

  // The mirrored protocols (skill §5/§8): the Driver wraps THIS object as
  // the KtDefinition's value, so KtDefinition reads them off the wrapper.
  // Canon is reference assignment — one array, two names; never copy.
  annotations: KtAnnotation[]
  description: Maybe<string>

  constructor(args: ModelProjectionConstructorArgs<Enrichments<undefined, undefined, undefined>>) {
    super(args)

    this.value = new ExampleDataClassValue({
      context: args.context,
      destinationPath: this.settings.exportPath
    })

    this.annotations = this.value.annotations
    this.description = this.value.description
  }

  // deno-lint-ignore no-explicit-any
  static schemaToValueFn: any = () => ({ toString: () => '' })
  static createIdentifier = createDataClass

  override toString(): string {
    return `${this.value}`
  }
}

Deno.test('skill-v3 worked example renders byte-for-byte as the skill promises', () => {
  const context = toGenerateContext()

  context.insert({ projection: ExampleProjection, ref: toSchemaComponentRef('User' as RefName) })

  const file = context.getFile(normalizeWorkspacePath('@/com/example/api/User.generated.kt'))

  assertEquals(
    file?.toString(),
    `package com.example.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class User(
    @SerialName("user_id")
    val userId: String,
    val name: String,
    val email: String? = null
)
`
  )
})
