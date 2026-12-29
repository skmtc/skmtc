/**
 * `context.insert` and the `insert` of an Index: one function for a
 * projection with params, an operation projection and a model projection.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assert, assertEquals, assertStrictEquals, assertStringIncludes } from '@std/assert'
import { StackTrail } from '@/context/StackTrail.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { Lang } from '@/dsl/Lang.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toIndexBase } from '@/dsl/toIndexBase.ts'
import { toParamsProjectionBase } from '@/dsl/toParamsProjectionBase.ts'
import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { RefName } from '@/types/RefName.ts'

const fileLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class FileSnippet extends SnippetBase {
  static lang: Lang = fileLang

  override toString(): string {
    return ''
  }
}

const OPERATIONS = 'operations'
const MODELS = 'models'

/** What says which group it is. */
type GroupParams = {
  /** The name of the group. */
  group: string
}

/** A route: an operation projection with no file of its own. */
class Route extends toOasOperationProjectionBase<Enrichments>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: ({ operation }) => `${operation.method}${operation.path.replaceAll('/', '_')}`,
  toIdentifierType: () => ({ type: 'entity' })
}) {
  override toString(): string {
    return `route(${this.operation.path})`
  }
}

/** A group: an Index with no file of its own. It is written only in the app. */
class Group extends toIndexBase<Route, GroupParams>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: ({ params }) => params.group,
  toIdentifierType: () => ({ type: 'entity' })
}) {
  override toString(): string {
    return `group(${this.definitions.join(', ')})`
  }
}

/** A model: a projection with a file of its own. */
class Model extends toModelProjectionBase<Enrichments>(FileSnippet, {
  id: MODELS,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.txt`)
}) {
  override toString(): string {
    return 'model()'
  }
}

/** The app: an Index with a file of its own. There is one for the run. */
class App extends toIndexBase<Route | Group | Model>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'app',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/app.txt')
}) {
  override toString(): string {
    return `app(${this.definitions.join('; ')})`
  }
}

/** A list: a projection with params and a file. Each of its params gives the same name and file. */
class List extends toParamsProjectionBase<GroupParams>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'list',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/list.txt')
}) {
  override toString(): string {
    return `list(${this.params.group})`
  }
}

const document = toDocumentObject(
  {
    openapi: '3.0.3',
    info: { title: 'Insert', version: '1.0.0' },
    paths: {
      '/cakes': { get: { responses: { '204': { description: 'Done' } } } },
      '/orders': { get: { responses: { '204': { description: 'Done' } } } }
    },
    components: { schemas: { Cake: { type: 'object' } } }
  },
  'insert document'
)

const cakeRef = toSchemaComponentRef('Cake' as RefName)

type TransformArgs = {
  context: GenerateContextType
  operation: OasOperation
}

/** Runs `transform` for each operation of the document, and gives the files and the errors of the run. */
const run = (transform: (args: TransformArgs) => void) => {
  const stack = {
    [MODELS]: toModelEntry({
      id: MODELS,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    }),
    [OPERATIONS]: toOasOperationEntry({
      id: OPERATIONS,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform
    })
  }

  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => stack

  const { artifacts, manifest } = toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: document },
    settings: { basePath: './src', generatedSuffix: '' },
    toGeneratorConfigMap: generators,
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(['TEST'])
  })

  return { artifacts, results: JSON.stringify(manifest.results) }
}

Deno.test('insert - the same params give the same definition, and the file has it once', () => {
  const apps = new Set<App>()

  const { artifacts } = run(({ context }) => {
    apps.add(context.insert({ projection: App }).toValue())
  })

  assertEquals(apps.size, 1)
  assertEquals(artifacts, { 'src/app.txt': 'def app = app()' })
})

Deno.test('insert - other params that give the same name and file fail the subject', () => {
  const messages: string[] = []

  run(({ context, operation }) => {
    try {
      context.insert({ projection: List, params: { group: operation.path } })
    } catch (error) {
      messages.push(String(error))
    }
  })

  assertEquals(messages.length, 1)
  assertStringIncludes(messages[0], 'Build its name or its path from the params.')
})

Deno.test('insert - an operation in an Index is one definition, from the context and from the Index', () => {
  const { artifacts } = run(({ context, operation }) => {
    const first = context.insert({ projection: Route, operation, index: context.insert({ projection: App }).toValue() })
    const second = context.insert({ projection: App }).toValue().insert({ projection: Route, operation })

    assertStrictEquals(first.definition, second.definition)
    assertEquals(first.toName(), second.toName())
  })

  assertEquals(artifacts, { 'src/app.txt': 'def app = app(def get_cakes = route(/cakes); def get_orders = route(/orders))' })
})

Deno.test('Index insert - a projection with no file is written only in the Index', () => {
  const { artifacts } = run(({ context, operation }) => {
    const app = context.insert({ projection: App })
    const group = app.toValue().insert({ projection: Group, params: { group: 'all' } })

    assertStrictEquals(group.toValue(), app.toValue().insert({ projection: Group, params: { group: 'all' } }).toValue())

    group.toValue().insert({ projection: Route, operation })
  })

  assertEquals(artifacts, {
    'src/app.txt': 'def app = app(def all = group(def get_cakes = route(/cakes), def get_orders = route(/orders)))'
  })
})

Deno.test('insert - a projection with no file fails the subject when no Index holds it', () => {
  const { artifacts, results } = run(({ context }) => {
    context.insert({ projection: Group, params: { group: 'all' } })
  })

  assertEquals(artifacts, {})
  assertStringIncludes(results, 'error')
})

Deno.test('Index insert - a model keeps its file: the Index holds it and its file imports it', () => {
  const imports: string[][] = []

  const { artifacts } = run(({ context }) => {
    const app = context.insert({ projection: App })
    const inserted = app.toValue().insert({ projection: Model, ref: cakeRef })

    assertEquals(inserted.toName(), 'Cake')

    const file = context.getFile(normalizeWorkspacePath('@/app.txt'))

    assert(file instanceof MockFile)
    imports.push([...file.imports.keys()])
  })

  assertEquals(artifacts, {
    'src/app.txt': 'def app = app(def Cake = model())',
    'src/models/Cake.txt': 'def Cake = model()'
  })
  assertEquals(imports.at(-1), ['@/models/Cake.txt'])
})
