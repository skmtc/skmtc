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
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import { type IndexConstructorArgs, toIndexBase } from '@/dsl/toIndexBase.ts'
import { type ParamsProjectionConstructorArgs, toParamsProjectionBase } from '@/dsl/toParamsProjectionBase.ts'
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

/** Runs `transform` for each operation of `source`, and gives the files and the errors of the run. */
const run = (transform: (args: TransformArgs) => void, source = document) => {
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
    document: { type: 'oas', value: source },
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

/** An Index with a file that does not import its members: its code loads each one at run time. */
class LazyApp extends toIndexBase<Model>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'lazyApp',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/lazy.txt'),
  importsMembers: false
}) {
  override toString(): string {
    return `lazy(${this.definitions.map(({ value }) => `load(${value.settings.exportPath})`).join('; ')})`
  }
}

Deno.test('Index insert - an Index with importsMembers: false holds a member with a file, and its file does not import it', () => {
  const imports: string[][] = []

  const { artifacts } = run(({ context }) => {
    const app = context.insert({ projection: LazyApp })

    app.toValue().insert({ projection: Model, ref: cakeRef })

    const file = context.getFile(normalizeWorkspacePath('@/lazy.txt'))

    assert(file instanceof MockFile)
    imports.push([...file.imports.keys()])
  })

  assertEquals(artifacts, {
    'src/lazy.txt': 'def lazyApp = lazy(load(@/models/Cake.txt))',
    'src/models/Cake.txt': 'def Cake = model()'
  })
  assertEquals(imports.at(-1), [])
})

/** A route whose name is the same for each operation: the run gives a counter where two are in one Index. */
class Listed extends toOasOperationProjectionBase<Enrichments>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'list',
  toIdentifierType: () => ({ type: 'entity' })
}) {
  override toString(): string {
    return this.operation.path
  }
}

/** A document with one GET for each path, with the tags of the path. */
const toTagged = (tagsByPath: Record<string, string[]>) =>
  toDocumentObject(
    {
      openapi: '3.0.3',
      info: { title: 'Tags', version: '1.0.0' },
      paths: Object.fromEntries(
        Object.entries(tagsByPath).map(([path, tags]) => [
          path,
          { get: { tags, responses: { '204': { description: 'Done' } } } }
        ])
      )
    },
    'tagged document'
  )

/** Inserts each operation into the group of each of its tags. */
const insertByTag = ({ context, operation }: TransformArgs) => {
  const app = context.insert({ projection: App }).toValue()

  operation.tags.forEach(group => {
    app.insert({ projection: Group, params: { group } }).toValue().insert({ projection: Listed, operation })
  })
}

Deno.test('Index insert - an operation in two Indexes claims its name in each: another operation of the second gets a counter', () => {
  const { artifacts, results } = run(insertByTag, toTagged({ '/shared': ['a', 'b'], '/other': ['b'] }))

  assert(!results.includes('error'))
  assertEquals(artifacts, {
    'src/app.txt': 'def app = app(def a = group(def list = /shared); def b = group(def list = /shared, def list2 = /other))'
  })
})

Deno.test('Index insert - a counter that an operation needs in one Index is not in its name in another', () => {
  const { artifacts } = run(insertByTag, toTagged({ '/other': ['a'], '/shared': ['a', 'b'] }))

  assertEquals(artifacts, {
    'src/app.txt': 'def app = app(def a = group(def list = /other, def list2 = /shared); def b = group(def list = /shared))'
  })
})

Deno.test('Index insert - the naming static of a member gives its name in the first Index that it is in', () => {
  const names: string[] = []

  run(args => {
    insertByTag(args)
    names.push(
      Listed.toIdentifierName({
        operation: args.operation,
        enrichments: { subject: undefined, generator: undefined, stack: undefined },
        variant: 'main'
      })
    )
  }, toTagged({ '/other': ['a'], '/shared': ['a', 'b'] }))

  assertEquals(names, ['list', 'list2'])
})

/** A service that inserts the route of each operation of the document when it is built. */
class Service extends toIndexBase<Route>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/service.txt')
}) {
  constructor(args: IndexConstructorArgs) {
    super(args)

    args.context.document.value.operations.forEach(operation => {
      this.insert({ projection: Route, operation })
    })
  }

  override toString(): string {
    return `service(${this.definitions.join(', ')})`
  }
}

Deno.test('Index insert - an Index inserts an operation member from its own constructor', () => {
  const { artifacts, results } = run(({ context, operation }) => {
    const service = context.insert({ projection: Service }).toValue()

    // The member is there already: a second insert gives that one.
    assertStrictEquals(
      service.insert({ projection: Route, operation }).definition,
      service.definitions.find(({ value }) => value.operation.path === operation.path)
    )
  })

  assert(!results.includes('error'))
  assertEquals(artifacts, {
    'src/service.txt': 'def PetsService = service(def get_cakes = route(/cakes), def get_orders = route(/orders))'
  })
})

/** A helper that operations share. It names an inline definition itself. */
class Helper extends toParamsProjectionBase(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'Helper',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/helper.txt')
}) {
  argsName: string

  constructor(args: ParamsProjectionConstructorArgs) {
    super(args)

    this.argsName = args.context.claimInlineName({
      name: 'HelperArgs',
      destinationPath: args.settings.exportPath,
      lang: fileLang
    })
  }

  override toString(): string {
    return this.argsName
  }
}

/** An operation that asks for the name of each other one. The operation of `/orders` uses the helper. */
class Create extends toOasOperationProjectionBase<Enrichments>(FileSnippet, {
  id: OPERATIONS,
  toIdentifierName: () => 'createOrders',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/create.txt')
}) {
  constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
    super(args)

    if (args.operation.path === '/orders') {
      this.insert({ projection: Helper })
    }
  }

  override toString(): string {
    return this.operation.path
  }
}

Deno.test('insert - an inline definition of a projection with params has no counter of the operation that inserts it first', () => {
  const { artifacts } = run(({ context, operation }) => {
    context.insert({ projection: Create, operation })
  })

  assertEquals(artifacts, {
    'src/create.txt': 'def createOrders = /cakes\n\ndef createOrders2 = /orders',
    'src/helper.txt': 'def Helper = HelperArgs'
  })
})
