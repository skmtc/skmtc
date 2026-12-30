/**
 * An insert is held to the `isSupported` of the projection's generator.
 *
 * The model generator here rejects a root model: the schema of a response
 * that is no component in the document. An operation generator inserts the
 * model of each response. The run must refuse the insert of the root model,
 * however the operation generator writes the ref.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { StackTrail } from '@/context/StackTrail.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { Lang } from '@/dsl/Lang.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { EmptyEnrichments } from '@/types/Enrichments.ts'

const lang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class Snippet extends SnippetBase {
  static lang: Lang = lang

  override toString(): string {
    return ''
  }
}

const MODELS = '@test/models'
const OPERATIONS = '@test/operations'

const Model = toModelProjectionBase<EmptyEnrichments>(Snippet, {
  id: MODELS,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.txt`)
})

const json = (schema: unknown) => ({
  responses: { '200': { description: 'ok', content: { 'application/json': { schema } } } }
})

// `GET /cakes` answers a list, which is a root model. `GET /cake` answers the component.
const document = toDocumentObject(
  {
    openapi: '3.0.3',
    info: { title: 'Cakes', version: '1.0.0' },
    paths: {
      '/cakes': { get: json({ type: 'array', items: { $ref: '#/components/schemas/Cake' } }) },
      '/cake': { get: json({ $ref: '#/components/schemas/Cake' }) }
    },
    components: { schemas: { Cake: { type: 'object' } } }
  },
  'cakes document'
)

type RunArgs = {
  /** The ref that the operation generator gives to the insert, from the ref of the response. */
  toInsertRef: (ref: RefParts) => RefParts
}

const run = ({ toInsertRef }: RunArgs) => {
  const asked: string[] = []

  const models = toModelEntry({
    id: MODELS,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    projections: [Model],
    isSupported: ({ ref, variant }) => {
      asked.push(`${ref.refName} ${ref.origin} ${variant}`)

      return ref.origin !== 'root'
    },
    transform: () => {}
  })

  const operations = toOasOperationEntry({
    id: OPERATIONS,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: ({ context, operation }) => {
      operation.toSuccessSchema().map(ref => context.insert({ projection: Model, ref: toInsertRef(ref) }))
    }
  })

  const result = toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: document },
    settings: { basePath: './src' },
    toGeneratorConfigMap: toStackOf([], {}, [models, operations]),
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(['TEST'])
  })

  const failures = result.manifest.parseIssues.filter(issue => issue.type === 'RUN_FAILED')

  return { asked, failures, paths: Object.keys(result.artifacts) }
}

const asGiven = (ref: RefParts) => ref
const byName = (ref: RefParts) => toSchemaComponentRef(ref.refName)

for (const [label, toInsertRef] of [
  ['the ref of the response', asGiven],
  ['a ref made from the name', byName]
] as const) {
  Deno.test(`an insert of a model that its generator rejects fails the run: ${label}`, () => {
    const { asked, failures, paths } = run({ toInsertRef })

    assertEquals(failures.length, 1)
    assertStringIncludes(
      failures[0].message,
      `Insert of a projection of '${MODELS}' for model 'GetApiCakesResponse' (variant 'main'): ` +
        `the isSupported of '${MODELS}' rejects this subject`
    )
    assertEquals(paths, [])
    // The insert asks with the origin that the document gives, as the run does.
    assertEquals(asked.includes('GetApiCakesResponse root main'), true)
    assertEquals(asked.includes('GetApiCakesResponse document main'), false)
  })
}
