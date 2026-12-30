/**
 * `Lang.oneDeclarationPerFile` in the real pipeline: two models whose
 * files differ only in case, and two models that ask for one name. Each
 * type gets a file of its own name when the generator builds the path
 * from `name`.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import { nothing } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import { JavaName } from '@/src/JavaName.ts'
import { JavaRecord } from '@/src/JavaRecord.ts'
import { java } from '@/src/JavaLang.ts'
import { toJavaModelProjectionBase } from '@/src/toJavaModelProjectionBase.ts'

const ID = '@test/gen-java-one-declaration'

const ModelBase = toJavaModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new JavaName(ref.refName).toTypeName(),
  toIdentifierType: () => ({ type: 'type' }),
  // The path is built from `name`, the name that the run gave the model.
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/models/${name}.java`)
})

class Model extends ModelBase {
  declaration: JavaRecord

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.declaration = new JavaRecord({ name: args.settings.identifier.name, javadoc: nothing, components: ['String id'] })
  }

  override toString(): string {
    return `${this.declaration}`
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Model],
  transform({ context, ref }) {
    context.insert({ projection: Model, ref })
  }
})

const generate = (schemas: Record<string, unknown>) =>
  toArtifacts({
    traceId: 'java-test',
    spanId: 'java-test',
    // The fixture is a plain literal: the OpenAPI document type is only asserted here.
    document: {
      type: 'oas',
      value: {
        openapi: '3.0.3',
        info: { title: 'Java fixture', version: '0.0.1' },
        paths: {},
        components: { schemas }
      } as never
    },
    settings: { basePath: './src/main/java/com/acme', generatedSuffix: '' },
    stackTrail: new StackTrail(['java', 'test']),
    // The cast bridges the config map's caller-chosen EnrichmentType generic.
    toGeneratorConfigMap: (() => ({ [entry.id]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

const object = { type: 'object', properties: { id: { type: 'string' } } }

Deno.test('the Java Lang states that a file holds one declaration', () => {
  assertEquals(java.oneDeclarationPerFile, true)
})

Deno.test('two types whose files differ only in case get a file each: the second has a counter', () => {
  const { artifacts, manifest } = generate({ SEGMENT: object, Segment: object })

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)
  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/main/java/com/acme/models/SEGMENT.java',
    'src/main/java/com/acme/models/Segment2.java'
  ])
  assertEquals(artifacts['src/main/java/com/acme/models/Segment2.java'].includes('record Segment2('), true)
})

Deno.test('two models that ask for one name get a file each, with the name of its type', () => {
  const { artifacts, manifest } = generate({ Interval: object, interval: object })

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)
  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/main/java/com/acme/models/Interval.java',
    'src/main/java/com/acme/models/Interval2.java'
  ])
  assertEquals(artifacts['src/main/java/com/acme/models/Interval2.java'].includes('record Interval2('), true)
})
