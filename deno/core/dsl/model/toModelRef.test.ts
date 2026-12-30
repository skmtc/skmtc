/**
 * Pending Definitions: the entry on the context's pending stack while a
 * model's projection is being constructed, and `toModelRef`, which finds it.
 * Real Drivers and a real `GenerateContext` with a neutral language (the
 * `MockFile` doubles); each test model's constructor references the models
 * its test graph lists, so a cycle in the graph is a cycle of inserts.
 */
import type { WorkspacePath } from '@/types/WorkspacePath.ts'
import { assertArrayIncludes, assertEquals, assertThrows } from '@std/assert'
import { assertSpyCalls, spy } from '@std/testing/mock'
import * as log from '@std/log'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { Lang } from '@/dsl/Lang.ts'
import { PendingDefinition } from '@/dsl/PendingDefinition.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import { isReferencedBack, toModelRef } from '@/dsl/model/ModelDriver.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import { toModelGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import { OasComponents } from '@/oas/components/Components.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasString } from '@/oas/string/String.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import type { EmptyEnrichments } from '@/types/Enrichments.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import type { RefName } from '@/types/RefName.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import { fillers } from '@/testing/mod.ts'

// A named logger with no handlers is silent.
const logger: log.Logger = log.getLogger('toModelRef-test-silent')

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) =>
    new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

type Graph = Record<string, string[]>

/** The models of `graph`, a model in its own file unless `shared` names it, and a context to insert them. */
const toModels = (graph: Graph, shared: string[] = []) => {
  const toPath = (refName: string) =>
    normalizeWorkspacePath(shared.includes(refName) ? '@/types/shared.generated.ts' : `@/types/${refName}.generated.ts`)

  class Model extends toModelProjectionBase<EmptyEnrichments>(NeutralSnippet, {
    id: '@test/models',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(toPath(ref.refName))
  }) {
    /** Each reference this model made: the name, whether it came back suspended, and whether it is inside a cycle. */
    refs: { name: string; suspended: boolean; inCycle: boolean }[]
    recursive: boolean

    constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
      super(args)

      if (args.ref.refName === 'Broken') {
        throw new Error('Broken cannot be constructed')
      }

      this.refs = (graph[args.ref.refName] ?? []).map(refName => {
        const ref = toModelRef({
          context: args.context,
          projection: Model,
          ref: toSchemaComponentRef(refName as RefName),
          destinationPath: args.settings.exportPath
        })

        return {
          name: ref.settings.identifier.name,
          suspended: ref.suspended,
          inCycle: !ref.suspended && ref.inCycle
        }
      })
      this.recursive = isReferencedBack({ context: args.context, settings: args.settings })
    }

    override toString() {
      return `[${this.refs.map(({ name }) => name).join(', ')}]`
    }
  }

  const context = new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations: [],
        components: new OasComponents({
          schemas: Object.fromEntries(
            [...Object.keys(graph), 'Broken'].map(name => [name, new OasString(fillers.OasString)])
          )
        })
      })
    },
    settings: undefined,
    logger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf(['@test/models'])
  })

  const valueOf = (refName: string): Model => {
    const found = context.findDefinition({ name: refName, exportPath: toPath(refName) })
    const value = found?.value

    if (!(value instanceof Model)) {
      throw new Error(`${refName} has no Definition`)
    }

    return value
  }

  return { Model, context, valueOf, toPath }
}

const pendingNames = (context: GenerateContext): string[] =>
  context.pendingStack.map(({ identifier }) => identifier.name)

const toMockFile = (context: GenerateContext, path: WorkspacePath): MockFile => {
  const file = context.getFile(path)

  if (!(file instanceof MockFile)) {
    throw new Error(`no MockFile at '${path}'`)
  }

  return file
}

/** The imports of the file at `path`, as they render. */
const toImports = (context: GenerateContext, path: WorkspacePath): string[] =>
  [...toMockFile(context, path).imports.values()].map(String)

/** A model of `projection` under construction, as the Driver puts it on the stack. */
const toPending = (name: string, projection: unknown) =>
  new PendingDefinition({
    identifier: new IdentifierBase({ name }),
    exportPath: normalizeWorkspacePath(`@/types/${name}.generated.ts`),
    generatorKey: toModelGeneratorKey({
      generatorId: '@test/models',
      ref: toSchemaComponentRef(name as RefName),
      variant: 'main'
    }),
    options: undefined,
    projection
  })

Deno.test('a cycle across two files: the reference back is suspended, imported, and counted', () => {
  // Cloudflare's email rules: a group holds conditions, and a condition can be a group.
  const { Model, context, valueOf } = toModels({
    Group: ['Condition'],
    Condition: ['Scalar', 'Group'],
    Scalar: []
  })

  context.insert({ projection: Model, ref: toSchemaComponentRef('Group' as RefName) })

  // Group → Condition is inside the cycle too: Condition reached Group while
  // Group was pending. Either model can be the first one loaded, so both
  // references in the cycle must be deferred, not only the one back.
  assertEquals(valueOf('Group').refs, [{ name: 'Condition', suspended: false, inCycle: true }])
  assertEquals(valueOf('Condition').refs, [
    { name: 'Scalar', suspended: false, inCycle: false },
    // The trap: Group's constructor has not returned, so its Definition is
    // not in the File. Without the marker the probe missed, and a second
    // Group projection was constructed, and a second Condition, without end.
    { name: 'Group', suspended: true, inCycle: false }
  ])
  // Only the model the cycle came back to is recursive.
  assertEquals(valueOf('Group').recursive, true)
  assertEquals(valueOf('Condition').recursive, false)
  // The reference back crosses files, so Condition's file imports Group.
  assertArrayIncludes(toImports(context, normalizeWorkspacePath('@/types/Condition.generated.ts')), [
    `import { Group } from '@/types/Group.generated.ts'`
  ])
  // Every marker is gone once its constructor returned.
  assertEquals(pendingNames(context), [])
})

Deno.test('a second reference into the cycle, found in the cache, is inside the cycle too', () => {
  // A → B → C → A, and A → C again. C is constructed through B, so A's own
  // reference to C is a cache hit: no construction runs to show the cycle.
  // C's Definition carries the model its construction led back to (A, still pending).
  const { Model, context, valueOf } = toModels({ A: ['B', 'C'], B: ['C'], C: ['A'] })

  context.insert({ projection: Model, ref: toSchemaComponentRef('A' as RefName) })

  assertEquals(valueOf('A').refs, [
    { name: 'B', suspended: false, inCycle: true },
    { name: 'C', suspended: false, inCycle: true }
  ])
  assertEquals(valueOf('B').refs, [{ name: 'C', suspended: false, inCycle: true }])
  assertEquals(valueOf('C').refs, [{ name: 'A', suspended: true, inCycle: false }])
})

Deno.test('a reference to a model whose own way back has completed is inside the cycle too', () => {
  // Microsoft Graph: user → driveItem → itemAnalytics → driveItem, and
  // user → site → itemAnalytics. All four are in one cycle.
  const { Model, context, valueOf } = toModels({
    User: ['DriveItem', 'Site'],
    DriveItem: ['Analytics', 'User'],
    Analytics: ['DriveItem'],
    Site: ['Analytics', 'User']
  })

  context.insert({ projection: Model, ref: toSchemaComponentRef('User' as RefName) })

  // The trap: Analytics led back to DriveItem alone, and DriveItem has
  // completed by the time Site refers to Analytics. DriveItem leads back to
  // User, which is still pending, so the cycle is not complete. An answer
  // from Analytics' own record alone wrote the reference directly, and the
  // module of Analytics threw when it was the first of the cycle to load.
  assertEquals(valueOf('Site').refs, [
    { name: 'Analytics', suspended: false, inCycle: true },
    { name: 'User', suspended: true, inCycle: false }
  ])

  // The way back can be longer: Item leads back to Inner, Inner to Middle and
  // Middle to Root. Only Root is still pending when Side refers to Item.
  const chain = toModels({
    Root: ['Middle', 'Side'],
    Middle: ['Inner', 'Root'],
    Inner: ['Item', 'Middle'],
    Item: ['Inner'],
    Side: ['Item', 'Root']
  })

  chain.context.insert({ projection: chain.Model, ref: toSchemaComponentRef('Root' as RefName) })

  assertEquals(chain.valueOf('Side').refs, [
    { name: 'Item', suspended: false, inCycle: true },
    { name: 'Root', suspended: true, inCycle: false }
  ])
})

Deno.test('the references inside a cycle are the same ones wherever the run enters it', () => {
  // A, B, C and D are one cycle. Leaf is below it and Outside is above it.
  const graph: Graph = {
    A: ['B', 'D'],
    B: ['C', 'Leaf'],
    C: ['A', 'D'],
    D: ['B'],
    Leaf: [],
    Outside: ['A']
  }
  const inside = ['A→B', 'A→D', 'B→C', 'C→A', 'C→D', 'D→B']

  // A reference is deferred when it comes back suspended or inside a cycle:
  // which of the two it is depends on the entry, and that it is one of them
  // must not.
  const toDeferred = (entry: string): string[] => {
    const { Model, context, valueOf } = toModels(graph)

    ;[entry, ...Object.keys(graph)].forEach(name =>
      context.insert({ projection: Model, ref: toSchemaComponentRef(name as RefName) })
    )

    return Object.keys(graph)
      .flatMap(name =>
        valueOf(name).refs.flatMap(ref => (ref.suspended || ref.inCycle ? [`${name}→${ref.name}`] : []))
      )
      .sort()
  }

  Object.keys(graph).forEach(entry => assertEquals(toDeferred(entry), inside, `entered at ${entry}`))
})

Deno.test('a reference into a cycle from outside it is not inside the cycle', () => {
  // Once Group's constructor returned, nothing of the cycle is pending: a
  // model outside the cycle refers to Condition directly.
  const { Model, context, valueOf } = toModels({
    Group: ['Condition'],
    Condition: ['Group'],
    Outside: ['Condition']
  })

  context.insert({ projection: Model, ref: toSchemaComponentRef('Group' as RefName) })
  context.insert({ projection: Model, ref: toSchemaComponentRef('Outside' as RefName) })

  assertEquals(valueOf('Outside').refs, [{ name: 'Condition', suspended: false, inCycle: false }])
})

Deno.test('a model that refers to itself is suspended in its own file, with no import', () => {
  const { Model, context, valueOf } = toModels({ Node: ['Node'] })

  context.insert({ projection: Model, ref: toSchemaComponentRef('Node' as RefName) })

  assertEquals(valueOf('Node').refs, [{ name: 'Node', suspended: true, inCycle: false }])
  assertEquals(valueOf('Node').recursive, true)
  assertEquals(toImports(context, normalizeWorkspacePath('@/types/Node.generated.ts')), [])
})

Deno.test("a model's Definition is added when its constructor returns, after what it refers to", () => {
  const { Model, context, toPath } = toModels({ A: ['B'], B: [] }, ['A', 'B'])

  context.insert({ projection: Model, ref: toSchemaComponentRef('A' as RefName) })

  const file = toMockFile(context, toPath('A'))

  // B's constructor returned first, so its Definition went in first.
  assertEquals(
    [...file.index.definitions.values()].map(({ identifier }) => identifier.name),
    ['B', 'A']
  )
  // The trap: A, which reads B, rendered above B, and the module fails when it loads.
  const rendered = `${file}`
  assertEquals(rendered.indexOf('def B') < rendered.indexOf('def A'), true)
})

Deno.test('a constructor that throws leaves no pending entry and no file', () => {
  const { Model, context, toPath } = toModels({})

  assertThrows(
    () => context.insert({ projection: Model, ref: toSchemaComponentRef('Broken' as RefName) }),
    Error,
    'Broken cannot be constructed'
  )
  // A pending entry left behind would answer every later insert of Broken.
  assertEquals(pendingNames(context), [])
  // The trap: a file made before the constructor ran stays, empty, and renders.
  assertEquals(context.getFile(toPath('Broken')), undefined)
})

Deno.test('the Driver refuses to construct a second projection for a pending model', () => {
  // A reference back must go through toModelRef. insert is the Driver:
  // it finds the entry and throws instead of starting a construction that
  // would never finish.
  const { Model, context } = toModels({})
  context.pendingStack.push(toPending('Loop', Model))

  assertThrows(
    () => context.insert({ projection: Model, ref: toSchemaComponentRef('Loop' as RefName) }),
    Error,
    'is being constructed further up the stack'
  )
})

Deno.test('another projection class under the name of a pending model is a clash', () => {
  // Same generator key, other class: two copies of one generator package, or
  // two projection classes under one generator id.
  const { Model, context } = toModels({})
  const { Model: OtherModel } = toModels({})
  context.pendingStack.push(toPending('Loop', OtherModel))

  assertThrows(
    () => context.insert({ projection: Model, ref: toSchemaComponentRef('Loop' as RefName) }),
    Error,
    "Registered definition mismatch: 'Loop' in file '@/types/Loop.generated.ts' is being built by another projection class"
  )
})

Deno.test("toModelRef builds a model's content settings once", () => {
  // A's insert builds A's settings; A's reference to B builds B's, and the
  // Driver that constructs B reuses them.
  const { Model, context } = toModels({ A: ['B'], B: [] })
  const toModelContentSettings = spy(context, 'toModelContentSettings')

  try {
    context.insert({ projection: Model, ref: toSchemaComponentRef('A' as RefName) })

    assertSpyCalls(toModelContentSettings, 2)
  } finally {
    toModelContentSettings.restore()
  }
})
