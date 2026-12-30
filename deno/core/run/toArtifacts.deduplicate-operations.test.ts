/**
 * `settings.generate.deduplicate` beyond component models (#602): two
 * operations that claim one name, an inline definition that asks for the
 * name of a component, and the export path of a name with a counter.
 *
 * Each case runs two ways: a plain run, and a run that gives each file when
 * it is complete (`onArtifact`). The two get to the subjects in another
 * order, and must give the same files.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { toIndexBase } from '@/dsl/toIndexBase.ts'
import { toParamsProjectionBase } from '@/dsl/toParamsProjectionBase.ts'
import { assert, assertEquals, assertStrictEquals, assertStringIncludes } from '@std/assert'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { ClientSettings, GenerateSettings } from '@/types/Settings.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

type DocumentParts = {
  paths?: Record<string, unknown>
  schemas?: Record<string, unknown>
}

const toDocument = ({ paths = {}, schemas = {} }: DocumentParts) =>
  toDocumentObject(
    { openapi: '3.0.3', info: { title: 'Names', version: '1.0.0' }, paths, components: { schemas } },
    'names document'
  )

/** A schema that stays inline: the parser extracts an inline object, and leaves an array of strings where it is. */
const inlineList = { type: 'array', items: { type: 'string' } }

const post = () => ({
  post: {
    requestBody: { content: { 'application/json': { schema: inlineList } } },
    responses: { '204': { description: 'Done' } }
  }
})

/** An operation with no body: the test is about the name of the operation, and a body is a model with a name. */
const bare = () => ({ post: { responses: { '204': { description: 'Done' } } } })

const fileLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

const toFolder = (path: string) => path.slice(0, path.lastIndexOf('/'))

/** A language in which a name is one definition in a folder, as in a Go package. */
const folderLang: Lang = { ...fileLang, toNameScope: ({ path }) => toFolder(path) }

/** A language in which a file holds one declaration, which has the name of the file, as in Java. */
const oneDeclarationLang: Lang = { ...folderLang, oneDeclarationPerFile: true }

class FileSnippet extends SnippetBase {
  static lang: Lang = fileLang

  override toString(): string {
    return ''
  }
}

class FolderSnippet extends SnippetBase {
  static lang: Lang = folderLang

  override toString(): string {
    return ''
  }
}

class OneDeclarationSnippet extends SnippetBase {
  static lang: Lang = oneDeclarationLang

  override toString(): string {
    return ''
  }
}

type SnippetClass = typeof FileSnippet

const noEnrichments: Enrichments = { subject: undefined, generator: undefined, stack: undefined }

/** The name of a path as core's `toEndpointName` joins it: no punctuation and no case. */
const toPathName = (path: string) => path.replace(/[^a-z0-9]/gi, '').toLowerCase()

/** A name with the first letter in upper case, and no other change. */
const capitalize = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`

type ModelNaming = {
  base: SnippetClass
  toName?: (refName: string) => string
  /** The path, from the model and from the name the run gave it. */
  toPath: (refName: string, name: string) => string
  /** How the definition of an inline object property gets its name. */
  inline?: 'insert' | 'claimInlineName'
}

/**
 * A model generator. Its definition names its model. Each property that is
 * an inline object gets a definition of its own, in the file of the model,
 * with the name of the model and the property.
 */
const toModel = ({ base, toName = name => name, toPath, inline }: ModelNaming) => {
  const Base = toModelProjectionBase<Enrichments>(base, {
    id: 'models',
    toIdentifierName: ({ ref }) => toName(ref.refName),
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, name, toWorkspacePath }) => toWorkspacePath(toPath(ref.refName, name))
  })

  return class Model extends Base {
    // deno-lint-ignore no-explicit-any
    static schemaToValueFn: any = ({ context }: { context: GenerateContextType }) =>
      new FileSnippet({ context })
    static createIdentifier = (name: string) => new IdentifierBase({ name })

    inlines: string[]

    constructor(args: ModelProjectionConstructorArgs<Enrichments>) {
      super(args)

      const { context, ref, settings } = args
      const value = context.resolveSchemaRefOnce(ref)
      const properties = value.isRef() || value.type !== 'object' ? {} : (value.properties ?? {})

      this.inlines = Object.entries(properties).flatMap(([key, property]) => {
        if (inline === undefined || property.isRef() || property.type !== 'array') {
          return []
        }

        const asked = `${toName(ref.refName)}${capitalize(key)}`

        if (inline === 'insert') {
          const inserted = context.insert({
            projection: Model,
            schema: property,
            name: asked,
            destinationPath: settings.exportPath
          })

          return [inserted.toName()]
        }

        // What a generator does when it names an inline schema itself.
        const name = context.claimInlineName({ name: asked, destinationPath: settings.exportPath, lang: base.lang })

        if (context.getFile(settings.exportPath) === undefined) {
          context.addFile(new MockFile({ path: settings.exportPath }))
        }

        context.register({
          destinationPath: settings.exportPath,
          definitions: [
            new MockDefinition({
              context,
              identifier: new IdentifierBase({ name }),
              value: new FileSnippet({ context })
            })
          ]
        })

        return [name]
      })
    }

    override toString(): string {
      return `${this.ref.refName}(${this.inlines.join(', ')})`
    }
  }
}

type ModelClass = ReturnType<typeof toModel>

type OperationNaming = {
  base: SnippetClass
  /** The path, from the name the run gave the operation. */
  toPath: (name: string) => string
  /** The model generator that renders the inline body of the operation, under the name of the path with `Body`. */
  body?: ModelClass
  /** What the name of the inline body is built from: the path (default), or the name of the run, as the stock generators do. */
  bodyFrom?: 'path' | 'identifier'
  id?: string
  /** The name the generator asks for. By default it drops the punctuation and the case of the path. */
  toName?: (operation: OasOperation) => string
}

const toOperationName = ({ method, path }: OasOperation) => `${method}${toPathName(path)}`

/** An operation generator whose name drops the punctuation and the case of the path. */
const toOperationProjection = ({
  base,
  toPath,
  body,
  bodyFrom = 'path',
  id = 'operations',
  toName = toOperationName
}: OperationNaming) => {
  const Base = toOasOperationProjectionBase<Enrichments>(base, {
    id,
    toIdentifierName: ({ operation }) => toName(operation),
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(toPath(name))
  })

  return class Operation extends Base {
    bodyName: string | undefined

    constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
      super(args)

      // The body is a component, so its position has a ref. The test names an
      // inline schema, as a generator names a schema that it builds itself.
      const schema = args.operation.toRequestBodySchema().valueOr(undefined)?.resolve()

      this.bodyName =
        body === undefined || schema === undefined
          ? undefined
          : this.insert({
              projection: body,
              schema,
              // From the path, two operations ask for one name. From the name of the run, none do.
              name:
                bodyFrom === 'path'
                  ? `${toPathName(args.operation.path)}Body`
                  : `${args.settings.identifier.name}Body`
            }).toName()
    }

    override toString(): string {
      return `${this.operation.method} ${this.operation.path}${this.bodyName === undefined ? '' : ` ${this.bodyName}`}`
    }
  }
}

type OperationClass = ReturnType<typeof toOperationProjection>

type RunArgs = {
  input: ReturnType<typeof toDocument>
  model?: ModelClass
  operation?: OperationClass
  generate?: GenerateSettings
  /** What the first operation of the run does before it is inserted. */
  onFirstOperation?: (context: GenerateContextType, operations: OasOperation[]) => void
  onArtifact?: (path: string, content: string) => void
}

const run = ({ input, model, operation, generate, onFirstOperation, onArtifact }: RunArgs) => {
  const first = { done: false }

  const stack = {
    ...(model === undefined
      ? {}
      : {
          models: toModelEntry({
            id: 'models',
            toEnrichmentSchema: () => emptyEnrichmentSchema,
            projections: [model],
            transform: ({ context, ref }) => {
              context.insert({ projection: model, ref })
            }
          })
        }),
    ...(operation === undefined
      ? {}
      : {
          operations: toOasOperationEntry({
            id: 'operations',
            toEnrichmentSchema: () => emptyEnrichmentSchema,
            projections: model === undefined ? [operation] : [operation, model],
            transform: ({ context, operation: subject }) => {
              if (!first.done) {
                first.done = true
                onFirstOperation?.(context, context.document.value.operations)
              }

              context.insert({ projection: operation, operation: subject })
            }
          })
        })
  }

  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => stack

  return toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: input },
    settings: { basePath: './src', generate },
    toGeneratorConfigMap: generators,
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(['TEST']),
    onArtifact
  })
}

type Result = ReturnType<typeof run>

const toIssues = (result: Result, type: string) =>
  result.manifest.parseIssues.filter(issue => issue.type === type)

/** The issues of a type, in a fixed order: a run reports a counter when it first uses the definition. */
const toSortedIssues = (result: Result, type: string) =>
  toIssues(result, type).toSorted((first, second) => first.message.localeCompare(second.message))

/**
 * A plain run, after a run that gives each file when it is complete was
 * checked against it: the same files, and the same warnings.
 */
const runBothWays = (args: Omit<RunArgs, 'onArtifact'>): Result => {
  const plain = run(args)
  const given: Record<string, string> = {}
  const released = run({ ...args, onArtifact: (path, content) => (given[path] = content) })

  assertEquals(toIssues(plain, 'RUN_FAILED'), [])
  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
  assertEquals(toSortedIssues(released, 'DUPLICATE_NAME'), toSortedIssues(plain, 'DUPLICATE_NAME'))

  return plain
}

// Three paths that differ only in punctuation and case, and one that does not clash.
const operationClash = toDocument({
  paths: { '/orders': post(), '/orders.': post(), '/Orders/': post(), '/users': post() }
})

const oneFile = (base: SnippetClass = FileSnippet) =>
  toOperationProjection({ base, toPath: () => '@/operations/all.txt' })

Deno.test('generate.deduplicate - the second operation that claims a name gets a counter, in the order of the document', () => {
  const result = runBothWays({ input: operationClash, operation: oneFile() })

  assertEquals(result.artifacts, {
    'src/operations/all.generated.txt': [
      'def postorders = post /orders',
      'def postorders2 = post /orders.',
      'def postorders3 = post /Orders/',
      'def postusers = post /users'
    ].join('\n\n')
  })
})

Deno.test('generate.deduplicate - an operation keeps its name when a run gets to a later operation first', () => {
  const operation = oneFile()

  const result = runBothWays({
    input: operationClash,
    operation,
    // The trap: the last operation of the name is inserted first. A name
    // from the order of arrival would give it `postorders`.
    onFirstOperation: (context, operations) => {
      context.insert({ projection: operation, operation: operations[2] })
    }
  })

  assertStringIncludes(result.artifacts['src/operations/all.generated.txt'], 'def postorders3 = post /Orders/')
  assertStringIncludes(result.artifacts['src/operations/all.generated.txt'], 'def postorders = post /orders\n')
})

Deno.test('generate.deduplicate - each operation that got a counter has one warning, which names both operations', () => {
  const result = run({ input: operationClash, operation: oneFile() })
  const issues = toIssues(result, 'DUPLICATE_NAME')

  assertEquals(issues.map(({ level, location }) => ({ level, location })), [
    { level: 'warning', location: 'operations|/orders.|post|main' },
    { level: 'warning', location: 'operations|/Orders/|post|main' }
  ])
  assertStringIncludes(
    issues[0].message,
    "'operations|/orders.|post|main' and 'operations|/orders|post|main' both have the name 'postorders' in '@/operations/all.generated.txt', so 'operations|/orders.|post|main' has the name 'postorders2'."
  )
  assertStringIncludes(issues[0].message, 'settings.generate.deduplicate')
})

Deno.test('generate.deduplicate - none: the second operation fails the run, and the error says how to fix the names', () => {
  const result = run({ input: operationClash, operation: oneFile(), generate: { deduplicate: 'none' } })
  const [failed] = toIssues(result, 'RUN_FAILED')

  assert(failed !== undefined)
  assertStringIncludes(failed.message, "Registered definition mismatch: 'postorders'")
  assertStringIncludes(failed.message, 'settings.generate.deduplicate')
  assertEquals(result.artifacts, {})
  assertEquals(toIssues(result, 'DUPLICATE_NAME'), [])
})

Deno.test('generate.deduplicate - the naming static of an operation reads the name of the run, also before the operation is built', () => {
  const operation = oneFile()
  const names: string[] = []

  run({
    input: operationClash,
    operation,
    onFirstOperation: (_context, operations) => {
      operations.forEach(subject => {
        names.push(
          operation.toIdentifierName({ operation: subject, enrichments: noEnrichments, variant: 'main' })
        )
      })
    }
  })

  assertEquals(names, ['postorders', 'postorders2', 'postorders3', 'postusers'])
})

Deno.test('generate.deduplicate - the scope of an operation name is the language\'s: a folder holds one definition of a name', () => {
  // Each operation has its own file, from its method and its path as written.
  const toOwnFiles = (base: SnippetClass) => {
    const Base = toOasOperationProjectionBase<Enrichments>(base, {
      id: 'operations',
      toIdentifierName: ({ operation }) => `${operation.method}${toPathName(operation.path)}`,
      toIdentifierType: () => ({ type: 'entity' }),
      toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`@/operations/${encodeURIComponent(operation.path)}.txt`)
    })

    return class Operation extends Base {
      bodyName: undefined

      override toString(): string {
        return `${this.operation.method} ${this.operation.path}`
      }
    }
  }

  const inFolder = runBothWays({ input: operationClash, operation: toOwnFiles(FolderSnippet) })

  assertEquals(inFolder.artifacts['src/operations/%2Forders..generated.txt'], 'def postorders2 = post /orders.')
  assertEquals(toIssues(inFolder, 'DUPLICATE_NAME').length, 2)

  const inFiles = runBothWays({ input: operationClash, operation: toOwnFiles(FileSnippet) })

  assertEquals(inFiles.artifacts['src/operations/%2Forders..generated.txt'], 'def postorders = post /orders.')
  assertEquals(toIssues(inFiles, 'DUPLICATE_NAME'), [])
})

Deno.test('generate.deduplicate - the name with the counter gets to toExportPath: an operation whose path is built from the name has its own file', () => {
  const result = runBothWays({
    input: operationClash,
    operation: toOperationProjection({ base: FolderSnippet, toPath: name => `@/operations/${name}.txt` })
  })

  assertEquals(result.artifacts, {
    'src/operations/postorders.generated.txt': 'def postorders = post /orders',
    'src/operations/postorders2.generated.txt': 'def postorders2 = post /orders.',
    'src/operations/postorders3.generated.txt': 'def postorders3 = post /Orders/',
    'src/operations/postusers.generated.txt': 'def postusers = post /users'
  })
})

// `Interval` and `interval` get one name from a generator that sets the first letter in upper case.
const intervals = toDocument({
  schemas: { Interval: { type: 'string' }, interval: { type: 'string' }, Other: { type: 'string' } }
})

Deno.test('generate.deduplicate - the name with the counter gets to toExportPath: the second model has the file of its name', () => {
  const result = runBothWays({
    input: intervals,
    model: toModel({ base: FolderSnippet, toName: capitalize, toPath: (_refName, name) => `@/models/${name}.java` })
  })

  assertEquals(result.artifacts, {
    'src/models/Interval.generated.java': 'def Interval = Interval()',
    'src/models/Interval2.generated.java': 'def Interval2 = interval()',
    'src/models/Other.generated.java': 'def Other = Other()'
  })
})

Deno.test('generate.deduplicate - a path that is not built from the name is the path of 0.64: the model with the counter is in the file of its model', () => {
  const result = runBothWays({
    input: intervals,
    model: toModel({ base: FolderSnippet, toName: capitalize, toPath: refName => `@/models/${refName}.txt` })
  })

  assertEquals(result.artifacts, {
    // `fileCase: merge` makes one file of `Interval.txt` and `interval.txt`.
    'src/models/Interval.generated.txt': 'def Interval = Interval()\n\ndef Interval2 = interval()',
    'src/models/Other.generated.txt': 'def Other = Other()'
  })
})

Deno.test('generate.deduplicate - a name is free in the scope of its own file: a counter does not get the name that a later file has', () => {
  // In a language that scopes a name to its file, `pet` gets `Pet2` only if
  // the file of `Pet2` has no `Pet2`. The component `Pet2` has it.
  const result = runBothWays({
    input: toDocument({ schemas: { Pet: { type: 'string' }, pet: { type: 'string' }, Pet2: { type: 'string' } } }),
    model: toModel({ base: FileSnippet, toName: capitalize, toPath: (_refName, name) => `@/models/${name}.txt` })
  })

  assertEquals(result.artifacts, {
    'src/models/Pet.generated.txt': 'def Pet = Pet()',
    'src/models/Pet2.generated.txt': 'def Pet2 = Pet2()',
    'src/models/Pet3.generated.txt': 'def Pet3 = pet()'
  })
})

// The names differ, and the files differ only in case.
const segments = toDocument({ schemas: { SEGMENT: { type: 'string' }, Segment: { type: 'string' } } })

const byName = (base: SnippetClass) =>
  toModel({ base, toPath: (_refName, name) => `@/models/${name}.java` })

Deno.test('Lang.oneDeclarationPerFile - two files that differ only in case are not merged: the second definition gets a counter and its own file', () => {
  const result = runBothWays({ input: segments, model: byName(OneDeclarationSnippet) })

  assertEquals(result.artifacts, {
    'src/models/SEGMENT.generated.java': 'def SEGMENT = SEGMENT()',
    'src/models/Segment2.generated.java': 'def Segment2 = Segment()'
  })

  const [issue] = toIssues(result, 'DUPLICATE_NAME')

  assertStringIncludes(
    issue.message,
    "'models|Segment|main' and 'models|SEGMENT|main' both have the file '@/models/SEGMENT.generated.java', so 'models|Segment|main' has the name 'Segment2'."
  )
})

Deno.test('Lang.oneDeclarationPerFile - a language that does not state it has the merge of 0.64: one file for both', () => {
  const result = runBothWays({ input: segments, model: byName(FolderSnippet) })

  assertEquals(result.artifacts, {
    'src/models/SEGMENT.generated.java': 'def SEGMENT = SEGMENT()\n\ndef Segment = Segment()'
  })
  assertEquals(toIssues(result, 'DUPLICATE_NAME'), [])
})

Deno.test('Lang.oneDeclarationPerFile - fileCase strict: the files are two files, and the second fails the run as before', () => {
  const result = run({
    input: segments,
    model: byName(OneDeclarationSnippet),
    generate: { fileCase: 'strict' }
  })
  const [failed] = toIssues(result, 'RUN_FAILED')

  assert(failed !== undefined)
  assertStringIncludes(failed.message, 'only in case')
  assertEquals(toIssues(result, 'DUPLICATE_NAME'), [])
})

Deno.test('Lang.oneDeclarationPerFile - a generator that does not build its path from the name gets the counter and no other file', () => {
  const result = runBothWays({
    input: segments,
    model: toModel({ base: OneDeclarationSnippet, toPath: refName => `@/models/${refName}.java` })
  })

  // The counter cannot move the file, so the two are merged as in 0.64.
  assertEquals(result.artifacts, {
    'src/models/SEGMENT.generated.java': 'def SEGMENT = SEGMENT()\n\ndef Segment2 = Segment()'
  })
})

Deno.test('Lang.oneDeclarationPerFile - none: no counter, and the two files are merged as in 0.64', () => {
  const result = run({
    input: segments,
    model: byName(OneDeclarationSnippet),
    generate: { deduplicate: 'none' }
  })

  assertEquals(toIssues(result, 'RUN_FAILED'), [])
  assertEquals(result.artifacts, {
    'src/models/SEGMENT.generated.java': 'def SEGMENT = SEGMENT()\n\ndef Segment = Segment()'
  })
})

// The property `amount` of `Transfer` gives the inline name `TransferAmount`,
// which a component has. `Transfer` is first: a run gets to the inline
// schema before it gets to the component.
const inlineClash = toDocument({
  schemas: {
    Transfer: { type: 'object', properties: { amount: inlineList } },
    TransferAmount: { type: 'string' },
    Account: { type: 'object', properties: { owner: inlineList } }
  }
})

const inPackage = (inline: ModelNaming['inline']) =>
  toModel({ base: FolderSnippet, toPath: refName => `@/models/${refName}.txt`, inline })

const inlineInPackage = {
  'src/models/Account.generated.txt': 'def AccountOwner = \n\ndef Account = Account(AccountOwner)',
  'src/models/Transfer.generated.txt': 'def TransferAmount2 = \n\ndef Transfer = Transfer(TransferAmount2)',
  'src/models/TransferAmount.generated.txt': 'def TransferAmount = TransferAmount()'
}

Deno.test('generate.deduplicate - a component always has its name: a schema that a generator inserts under it gets a counter', () => {
  const result = runBothWays({ input: inlineClash, model: inPackage('insert') })

  assertEquals(result.artifacts, inlineInPackage)
})

Deno.test('generate.deduplicate - a component always has its name: an inline definition that a generator names with claimInlineName gets a counter', () => {
  const result = runBothWays({ input: inlineClash, model: inPackage('claimInlineName') })

  assertEquals(result.artifacts, inlineInPackage)
})

Deno.test('generate.deduplicate - an inline definition that got a counter has one warning, which names the model that has its name', () => {
  const result = run({ input: inlineClash, model: inPackage('insert') })
  const issues = toIssues(result, 'DUPLICATE_NAME')

  assertEquals(issues.length, 1)
  assertEquals(issues[0].location, 'models|TransferAmount|main')
  assertStringIncludes(
    issues[0].message,
    "An inline definition and 'models|TransferAmount|main' both have the name 'TransferAmount' in '@/models', so the inline definition has the name 'TransferAmount2'."
  )
})

Deno.test('generate.deduplicate - none: an inline definition that asks for the name of a component keeps that name, as before', () => {
  const result = run({
    input: inlineClash,
    model: inPackage('insert'),
    generate: { deduplicate: 'none' }
  })

  // The folder has two definitions named `TransferAmount`: no file has both,
  // so core reports nothing, as in 0.64. The compiler of the language does.
  assertEquals(toIssues(result, 'DUPLICATE_NAME'), [])
  assertEquals(result.artifacts['src/models/Transfer.generated.txt'], 'def TransferAmount = \n\ndef Transfer = Transfer(TransferAmount)')
})

Deno.test('generate.deduplicate - an inline definition of an operation with a counter gets the same counter', () => {
  const model = toModel({ base: FileSnippet, toPath: refName => `@/models/${refName}.txt` })

  const result = runBothWays({
    input: operationClash,
    model,
    operation: toOperationProjection({ base: FileSnippet, toPath: () => '@/operations/all.txt', body: model }),
    // The trap: the inline body of the last operation is made first. It asks
    // for `ordersBody`, as the first operation does.
    onFirstOperation: (context, operations) => {
      context.insert({
        projection: toOperationProjection({ base: FileSnippet, toPath: () => '@/operations/all.txt', body: model }),
        operation: operations[2]
      })
    }
  })

  const file = result.artifacts['src/operations/all.generated.txt']

  assertStringIncludes(file, 'def postorders = post /orders ordersBody')
  assertStringIncludes(file, 'def postorders2 = post /orders. ordersBody2')
  assertStringIncludes(file, 'def postorders3 = post /Orders/ ordersBody3')
  assertStringIncludes(file, 'def postusers = post /users usersBody')
  // One warning for each operation, and none for its inline definition.
  assertEquals(toIssues(result, 'DUPLICATE_NAME').length, 2)
})

const toSha256 = async (artifacts: Record<string, string>): Promise<string> => {
  const text = JSON.stringify(Object.entries(artifacts).toSorted(([first], [second]) => first.localeCompare(second)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** An operation generator with one file for each operation, and a name that no two operations share. */
const toUniqueOperation = (toPath: (operation: OasOperation, name: string) => string) => {
  const Base = toOasOperationProjectionBase<Enrichments>(FolderSnippet, {
    id: 'operations',
    toIdentifierName: ({ operation }) => `${operation.method} ${operation.path}`,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ operation, name, toWorkspacePath }) => toWorkspacePath(toPath(operation, name))
  })

  return class Operation extends Base {
    bodyName: undefined

    override toString(): string {
      return `${this.operation.method} ${this.operation.path}`
    }
  }
}

/**
 * The SHA-256 of the files of `core/_schemas/remote-com.json` on main at
 * core 0.64.3, before #602: one file for each component model and one for
 * each operation, with names that do not clash.
 */
const REMOTE_COM_ON_MAIN = '33820e76cf1b6a5d3c71317ddfeffcc40474af505c86ac4ba5d59e2847338992'

Deno.test('generate.deduplicate - a document with no clash gives the bytes of core 0.64.3, also when the paths are built from the name', async () => {
  const input = toDocumentObject(
    JSON.parse(await Deno.readTextFile(new URL('../_schemas/remote-com.json', import.meta.url))),
    'remote-com.json'
  )

  // As a generator of 0.64 writes them: the path from the subject.
  const fromSubject = runBothWays({
    input,
    model: toModel({ base: FolderSnippet, toPath: refName => `@/models/${refName}.txt` }),
    operation: toUniqueOperation(({ method, path }) => `@/operations/${encodeURIComponent(`${method} ${path}`)}.txt`)
  })

  // As a generator can write them now: the path from the name of the run.
  const fromName = runBothWays({
    input,
    model: toModel({ base: FolderSnippet, toPath: (_refName, name) => `@/models/${name}.txt` }),
    operation: toUniqueOperation((_operation, name) => `@/operations/${encodeURIComponent(name)}.txt`)
  })

  // The parser extracts each inline schema, and each is one more model with a
  // file of its own. The files of 0.64.3 are the others.
  const components = new Set(Object.keys(input.components?.schemas ?? {}))
  const ofMain = (artifacts: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(artifacts).filter(([path]) => {
        const [, model] = /^src\/models\/(.+)\.generated\.txt$/.exec(path) ?? []

        return model === undefined || components.has(model)
      })
    )

  assertEquals(toIssues(fromSubject, 'DUPLICATE_NAME'), [])
  assert(Object.keys(fromSubject.artifacts).length > 100)
  assert(Object.keys(fromSubject.artifacts).length > Object.keys(ofMain(fromSubject.artifacts)).length)
  assertEquals(await toSha256(ofMain(fromSubject.artifacts)), REMOTE_COM_ON_MAIN)
  assertEquals(await toSha256(ofMain(fromName.artifacts)), REMOTE_COM_ON_MAIN)
})

/**
 * A generator that writes one definition for all the operations of a file,
 * as `@skmtc/gen-express` writes `app`: the definition has no subject, the
 * first operation inserts it, and each one adds a line to it.
 */
const AccumulatorBase = toParamsProjectionBase(FileSnippet, {
  id: 'operations',
  toIdentifierName: () => 'app',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/routes.generated.txt')
})

class Accumulator extends AccumulatorBase {
  routes: string[] = []

  override toString(): string {
    return this.routes.join(', ')
  }
}

type AccumulatorRunArgs = {
  settings?: Pick<ClientSettings, 'include' | 'skip'>
  isSupported?: (operation: OasOperation) => boolean
  onArtifact?: (path: string, content: string) => void
}

const runAccumulator = ({ settings, isSupported = () => true, onArtifact }: AccumulatorRunArgs) => {
  const stack = {
    operations: toOasOperationEntry({
      id: 'operations',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      isSupported: ({ operation }) => isSupported(operation),
      transform: ({ context, operation }) => {
        context.insert({ projection: Accumulator }).toValue().routes.push(`${operation.method} ${operation.path}`)
      }
    })
  }

  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => stack

  return toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: operationClash },
    settings: { basePath: './src', ...settings },
    toGeneratorConfigMap: generators,
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(['TEST']),
    onArtifact
  })
}

/** The file of the accumulator in a plain run, after a run that gives each file when it is complete gave the same. */
const toRoutesBothWays = (args: Omit<AccumulatorRunArgs, 'onArtifact'>): string => {
  const plain = runAccumulator(args)
  const given: Record<string, string> = {}
  const released = runAccumulator({ ...args, onArtifact: (path, content) => (given[path] = content) })

  assertEquals(toIssues(plain, 'RUN_FAILED'), [])
  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  assertEquals(toIssues(plain, 'DUPLICATE_NAME'), [])
  assertEquals(given, plain.artifacts)

  return plain.artifacts['src/routes.generated.txt']
}

Deno.test('generate.deduplicate - one definition for many operations keeps its name and gets no warning', () => {
  assertEquals(toRoutesBothWays({}), 'def app = post /orders, post /orders., post /Orders/, post /users')
})

Deno.test('generate.deduplicate - an operation that the generator does not take claims no name: the first one it takes has the name', () => {
  // The trap: the first operation of the document is not the first of the
  // run. With a name for each operation of the document, the definition
  // would be `app2`, and each later operation would insert one more.
  const expected = 'def app = post /orders., post /Orders/, post /users'

  assertEquals(toRoutesBothWays({ isSupported: ({ path }) => path !== '/orders' }), expected)
  assertEquals(toRoutesBothWays({ settings: { skip: [{ operations: { '/orders': { post: [] } } }] } }), expected)
  assertEquals(
    toRoutesBothWays({
      settings: { include: [{ operations: { '/orders.': { post: [] }, '/Orders/': { post: [] }, '/users': { post: [] } } }] }
    }),
    expected
  )
})

// A component, and operations whose name is the name of the component, in one folder.
const modelAndOperations = toDocument({
  paths: { '/orders': bare(), '/orders.': bare() },
  schemas: { postorders: { type: 'string' } }
})

Deno.test('generate.deduplicate - a model and an operation in one scope: the model keeps its name in any run order', () => {
  const result = runBothWays({
    input: modelAndOperations,
    model: toModel({ base: FolderSnippet, toPath: () => '@/api/models.txt' }),
    operation: toOperationProjection({ base: FolderSnippet, toPath: () => '@/api/ops.txt' })
  })

  assertEquals(result.artifacts, {
    'src/api/models.generated.txt': 'def postorders = postorders()',
    'src/api/ops.generated.txt': 'def postorders2 = post /orders\n\ndef postorders3 = post /orders.'
  })
})

Deno.test('Lang.oneDeclarationPerFile - models and operations whose files differ only in case: the models keep their names in any run order', () => {
  const result = runBothWays({
    input: toDocument({
      paths: { '/orders': bare(), '/Orders': bare() },
      schemas: { Postorders: { type: 'string' }, postorders: { type: 'string' } }
    }),
    model: toModel({ base: OneDeclarationSnippet, toPath: (_refName, name) => `@/api/${name}.java` }),
    operation: toOperationProjection({ base: OneDeclarationSnippet, toPath: name => `@/api/${name}.java` })
  })

  assertEquals(Object.values(result.artifacts).toSorted(), [
    'def Postorders = Postorders()',
    'def postorders2 = postorders()',
    'def postorders3 = post /orders',
    'def postorders4 = post /Orders'
  ])
})

Deno.test('Lang.oneDeclarationPerFile - an Index that gets a counter gets the file of its name', () => {
  class Service extends toIndexBase(OneDeclarationSnippet, {
    id: 'operations',
    toIdentifierName: () => 'PetsService',
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/api/${name}.java`)
  }) {
    override toString(): string {
      return `service ${this.settings.identifier.name}`
    }
  }

  const result = runBothWays({
    input: toDocument({ paths: { '/pets': bare() }, schemas: { PetsService: { type: 'string' } } }),
    model: toModel({ base: OneDeclarationSnippet, toPath: (_refName, name) => `@/api/${name}.java` }),
    operation: toOperationProjection({ base: OneDeclarationSnippet, toPath: name => `@/api/${name}.java` }),
    onFirstOperation: context => {
      const inserted = context.insert({ projection: Service })

      assertStrictEquals(context.insert({ projection: Service }).definition, inserted.definition)
      assertEquals(inserted.toName(), 'PetsService2')
    }
  })

  assertEquals(result.artifacts, {
    'src/api/PetsService.generated.java': 'def PetsService = PetsService()',
    'src/api/PetsService2.generated.java': 'def PetsService2 = service PetsService2',
    'src/api/postpets.generated.java': 'def postpets = post /pets'
  })
})

Deno.test('generate.deduplicate - an inline definition and an operation in one scope: the operation keeps its name in any run order', () => {
  const result = runBothWays({
    input: toDocument({
      paths: { '/orders': bare() },
      schemas: { Holder: { type: 'object', properties: { orders: inlineList } } }
    }),
    model: toModel({ base: FolderSnippet, toName: () => 'post', toPath: () => '@/api/models.txt', inline: 'claimInlineName' }),
    operation: toOperationProjection({
      base: FolderSnippet,
      toPath: () => '@/api/ops.txt',
      toName: ({ method, path }) => `${method}${capitalize(toPathName(path))}`
    })
  })

  assertEquals(result.artifacts, {
    'src/api/models.generated.txt': 'def postOrders2 = \n\ndef post = Holder(postOrders2)',
    'src/api/ops.generated.txt': 'def postOrders = post /orders'
  })
})

Deno.test('generate.deduplicate - an inline name built from the name of the run does not get the counter twice', () => {
  const model = toModel({ base: FileSnippet, toPath: refName => `@/models/${refName}.txt` })

  const result = runBothWays({
    input: operationClash,
    model,
    operation: toOperationProjection({ base: FileSnippet, toPath: () => '@/operations/all.txt', body: model, bodyFrom: 'identifier' })
  })

  const file = result.artifacts['src/operations/all.generated.txt']

  assertStringIncludes(file, 'def postorders = post /orders postordersBody')
  assertStringIncludes(file, 'def postorders2 = post /orders. postorders2Body')
  assertStringIncludes(file, 'def postorders3 = post /Orders/ postorders3Body')
  assertStringIncludes(file, 'def postusers = post /users postusersBody')
  assertEquals(toIssues(result, 'DUPLICATE_NAME').length, 2)
})

Deno.test('generate.deduplicate - a generator that settings.skip removes claims no name', () => {
  const client = toOperationProjection({ base: FolderSnippet, id: 'client', toPath: () => '@/api/client.txt' })
  const server = toOperationProjection({ base: FolderSnippet, id: 'server', toPath: () => '@/api/server.txt' })

  const toEntry = (projection: OperationClass) =>
    toOasOperationEntry({
      id: projection.id,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [projection],
      transform: ({ context, operation }) => {
        context.insert({ projection, operation })
      }
    })

  const stack = { client: toEntry(client), server: toEntry(server) }

  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => stack

  const toRun = (onArtifact?: (path: string, content: string) => void) =>
    toArtifacts({
      traceId: 'trace',
      spanId: 'span',
      document: { type: 'oas', value: toDocument({ paths: { '/orders': post() } }) },
      settings: { basePath: './src', skip: ['client'] },
      toGeneratorConfigMap: generators,
      startAt: 0,
      silent: true,
      stackTrail: new StackTrail(['TEST']),
      onArtifact
    })

  const given: Record<string, string> = {}
  const released = toRun((path, content) => (given[path] = content))
  const plain = toRun()

  assertEquals(plain.artifacts, { 'src/api/server.generated.txt': 'def postorders = post /orders' })
  assertEquals(given, plain.artifacts)
  assertEquals(toIssues(plain, 'DUPLICATE_NAME'), [])
  assertEquals(toIssues(released, 'DUPLICATE_NAME'), [])
})
