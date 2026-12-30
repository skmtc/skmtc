/**
 * `settings.generate`: two models that claim one name, and two export paths
 * that differ only in case (#585).
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import type { ToModelExportPathArgs } from '@/dsl/model/types.ts'
import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelRef } from '@/dsl/model/ModelDriver.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { ClientSettings, GenerateSettings } from '@/types/Settings.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import type { RefName } from '@/types/RefName.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import * as v from 'valibot'
import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'

const schema = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const toDocument = (schemas: Record<string, unknown>) =>
  toDocumentObject(
    { openapi: '3.0.3', info: { title: 'Names', version: '1.0.0' }, paths: {}, components: { schemas } },
    'names document'
  )

// `AuditLog` and `audit_log` get one name from a generator that drops the
// underscore and the case. `Holder` refers to both, the second one first.
const nameClash = toDocument({
  AuditLog: { type: 'string' },
  audit_log: { type: 'string' },
  Holder: { type: 'object', properties: { second: schema('audit_log'), first: schema('AuditLog') } }
})

// The two names differ, and their paths differ only in case.
const caseClash = toDocument({
  WebAuthn: { type: 'string' },
  Webauthn: { type: 'string' },
  Holder: { type: 'object', properties: { second: schema('Webauthn'), first: schema('WebAuthn') } }
})

const fileLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

/** A language in which a name is one definition in a folder, as in a Go package. */
const folderLang: Lang = {
  ...fileLang,
  toNameScope: ({ path }) => path.slice(0, path.lastIndexOf('/'))
}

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

const noEnrichments: Enrichments = { subject: undefined, generator: undefined, stack: undefined }

type Naming = {
  toName: (refName: string) => string
  toPath: (refName: string) => string
}

/** One name for `AuditLog` and `audit_log`, in one file. */
const lowerNames: Naming = {
  toName: refName => refName.replaceAll('_', '').toLowerCase(),
  toPath: refName => `@/models/${refName.replaceAll('_', '').toLowerCase()}.txt`
}

/** One name for `AuditLog` and `audit_log`, each in its own file of one folder. */
const ownFiles: Naming = {
  toName: lowerNames.toName,
  toPath: refName => `@/models/${refName}.txt`
}

/** The name and the path as the document has them. */
const asWritten: Naming = {
  toName: refName => refName,
  toPath: refName => `@/models/${refName}.txt`
}

/** The models whose definition throws when it is rendered. A test adds to it and clears it. */
const brokenModels = new Set<string>()

/** A model generator whose definition names its model and each model it refers to, with the path of each. */
const toModel = (base: typeof FileSnippet, { toName, toPath }: Naming, id = 'models') => {
  const Base = toModelProjectionBase<Enrichments>(base, {
    id,
    toIdentifierName: ({ ref }) => toName(ref.refName),
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(toPath(ref.refName))
  })

  return class Model extends Base {
    refs: string[]

    constructor(args: ModelProjectionConstructorArgs<Enrichments>) {
      super(args)

      const value = args.context.resolveSchemaRefOnce(args.ref)
      const properties = value.isRef() || value.type !== 'object' ? {} : (value.properties ?? {})

      this.refs = Object.values(properties).flatMap(property => {
        if (!property.isRef()) {
          return []
        }

        const { settings } = toModelRef({
          context: args.context,
          ref: property,
          projection: Model,
          destinationPath: args.settings.exportPath
        })

        return [`${settings.identifier.name} in ${settings.exportPath}`]
      })
    }

    override toString(): string {
      if (brokenModels.has(this.ref.refName)) {
        throw new Error('toString broke')
      }

      return `${this.ref.refName}(${this.refs.join(', ')})`
    }
  }
}

/** Takes the empty block that a variant has in the enrichments of a test. */
const variantEnrichmentSchema = v.object({
  subject: v.optional(v.object({})),
  generator: v.optional(v.unknown()),
  stack: v.optional(v.unknown())
})

type RunArgs = {
  input: ReturnType<typeof toDocument>
  model: ReturnType<typeof toModel>
  /** A second model generator, `others`, that runs after `models`. */
  other?: ReturnType<typeof toModel>
  generate?: GenerateSettings
  settings?: Pick<ClientSettings, 'include' | 'skip' | 'enrichments'>
  /** The variants of `models` have enrichments: an empty block for each. */
  withVariants?: boolean
  onTransform?: (refName: string, context: GenerateContextType) => void
  onArtifact?: (path: string, content: string) => void
}

const run = ({
  input,
  model,
  other,
  generate,
  settings,
  withVariants,
  onTransform,
  onArtifact
}: RunArgs) => {
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    models: toModelEntry({
      id: 'models',
      toEnrichmentSchema: () => (withVariants === true ? variantEnrichmentSchema : emptyEnrichmentSchema),
      projections: [model],
      transform: ({ context, ref }) => {
        context.insert({ projection: model, ref })
        onTransform?.(ref.refName, context)
      }
    }),
    ...(other === undefined
      ? {}
      : {
          others: toModelEntry({
            id: 'others',
            toEnrichmentSchema: () => emptyEnrichmentSchema,
            projections: [other],
            transform: ({ context, ref }) => {
              context.insert({ projection: other, ref })
            }
          })
        })
  })

  return toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: input },
    settings: { basePath: './src', generate, ...settings },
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

Deno.test('generate.deduplicate - the second model that claims a name gets a counter, and each reference has the name of its model', () => {
  const result = run({ input: nameClash, model: toModel(FileSnippet, lowerNames) })

  assertEquals(toIssues(result, 'RUN_FAILED'), [])

  // The trap: `Holder` lists `audit_log` first. A name that came from the
  // order of the references would give it `auditlog`.
  assertEquals(result.artifacts, {
    'src/models/auditlog.generated.txt': 'def auditlog = AuditLog()\n\ndef auditlog2 = audit_log()',
    'src/models/holder.generated.txt':
      'def holder = Holder(auditlog2 in @/models/auditlog.generated.txt, auditlog in @/models/auditlog.generated.txt)'
  })
})

Deno.test('generate.deduplicate - each model that got a counter has one warning, which names both models', () => {
  const result = run({ input: nameClash, model: toModel(FileSnippet, lowerNames) })
  const issues = toIssues(result, 'DUPLICATE_NAME')

  assertEquals(issues.length, 1)
  assertEquals(issues[0].level, 'warning')
  assertEquals(issues[0].location, 'models|audit_log|main')
  assertStringIncludes(
    issues[0].message,
    "'models|audit_log|main' and 'models|AuditLog|main' both have the name 'auditlog' in '@/models/auditlog.generated.txt', so 'models|audit_log|main' has the name 'auditlog2'."
  )
  assertStringIncludes(issues[0].message, 'settings.generate.deduplicate')
})

Deno.test('generate.deduplicate - a run with no clash has no warning', () => {
  const result = run({ input: nameClash, model: toModel(FileSnippet, asWritten) })

  assertEquals(toIssues(result, 'DUPLICATE_NAME'), [])
  assertEquals(toIssues(result, 'RUN_FAILED'), [])
})

Deno.test('generate.deduplicate - none: the second model fails the run, and the error says how to fix the names', () => {
  const result = run({
    input: nameClash,
    model: toModel(FileSnippet, lowerNames),
    generate: { deduplicate: 'none' }
  })
  const [failed] = toIssues(result, 'RUN_FAILED')

  assert(failed !== undefined)
  assertStringIncludes(failed.message, "Registered definition mismatch: 'auditlog'")
  assertStringIncludes(failed.message, 'settings.generate.deduplicate')
  assertEquals(result.artifacts, {})
  assertEquals(toIssues(result, 'DUPLICATE_NAME'), [])
})

const auditLogRef = toSchemaComponentRef('audit_log' as RefName)

Deno.test('generate.deduplicate - with increment, a clash that the counter does not resolve fails with no advice to set it', () => {
  const model = toModel(FileSnippet, lowerNames)

  const result = run({
    input: nameClash,
    model,
    onTransform: (refName, context) => {
      if (refName !== 'AuditLog') {
        return
      }

      // A definition of another kind has the name of the model `Holder`, in its file.
      const path = normalizeWorkspacePath('@/models/holder.generated.txt')

      context.addFile(new MockFile({ path }))
      context.register({
        destinationPath: path,
        definitions: [
          new MockDefinition({
            context,
            identifier: new IdentifierBase({ name: 'holder' }),
            value: new FileSnippet({ context })
          })
        ]
      })
    }
  })
  const [failed] = toIssues(result, 'RUN_FAILED')

  assert(failed !== undefined)
  assertStringIncludes(failed.message, "Registered definition mismatch: 'holder'")
  assertEquals(failed.message.includes('settings.generate.deduplicate'), false)
})

Deno.test('generate.deduplicate - a naming static called on its class in a run answers with the name of the run, also before the model is built', () => {
  const model = toModel(FileSnippet, lowerNames)
  const toName = () =>
    model.toIdentifierName({ ref: auditLogRef, enrichments: noEnrichments, variant: 'main' })
  const inRun: Record<string, string> = {}

  run({ input: nameClash, model, onTransform: refName => (inRun[refName] = toName()) })

  // `audit_log` has its counter while `AuditLog` is the subject: the run
  // names each component model when it first names one.
  assertEquals(inRun, { AuditLog: 'auditlog2', audit_log: 'auditlog2', Holder: 'auditlog2' })
  // Outside a run, the name is the generator's.
  assertEquals(toName(), 'auditlog')
})

Deno.test('generate.deduplicate - a naming static called away from its class answers with the name of the generator', () => {
  const model = toModel(FileSnippet, lowerNames)
  const { toIdentifierName } = model
  const inRun: string[] = []

  run({
    input: nameClash,
    model,
    onTransform: () =>
      inRun.push(toIdentifierName({ ref: auditLogRef, enrichments: noEnrichments, variant: 'main' }))
  })

  assertEquals(new Set(inRun), new Set(['auditlog']))
})

Deno.test('generate.deduplicate - a naming static reads the name of the run: the arguments of its caller do not change it, and it calls no toExportPath', () => {
  const pathCalls: unknown[] = []
  // A generator whose path reads a part of the enrichments that a caller of the naming static can leave out.
  const Base = toModelProjectionBase<Enrichments>(FileSnippet, {
    id: 'models',
    toIdentifierName: ({ ref, enrichments }) =>
      // The trap: a name that the caller's enrichments could change.
      `${lowerNames.toName(ref.refName)}${enrichments === undefined ? 'NoEnrichments' : ''}`,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, enrichments, toWorkspacePath }) => {
      pathCalls.push(enrichments)

      if (enrichments === undefined) {
        throw new Error('toExportPath needs its enrichments')
      }

      return toWorkspacePath(lowerNames.toPath(ref.refName))
    }
  })

  class Model extends Base {
    refs: string[] = []

    override toString(): string {
      return this.ref.refName
    }
  }

  const named: string[] = []

  const result = run({
    input: nameClash,
    model: Model,
    onTransform: () => {
      const pathCallsBefore = pathCalls.length

      // @ts-expect-error a caller that passes less than the statics read
      named.push(Model.toIdentifierName({ ref: auditLogRef, enrichments: undefined, variant: 'main' }))

      assertEquals(pathCalls.length, pathCallsBefore)
    }
  })

  assertEquals(toIssues(result, 'RUN_FAILED'), [])
  assertEquals(new Set(named), new Set(['auditlog2']))
})

Deno.test('generate.deduplicate - a naming static of a subclass that has its own toExportPath answers with the name of the definition', () => {
  // The base puts each model in its own file. The subclass puts both in one.
  const base = toModel(FileSnippet, ownFiles)

  class Sub extends base {
    static override toExportPath = ({ ref, toWorkspacePath }: ToModelExportPathArgs<unknown, unknown>) =>
      toWorkspacePath(lowerNames.toPath(ref.refName))
  }

  const named: string[] = []

  const result = run({
    input: nameClash,
    model: Sub,
    onTransform: () =>
      named.push(Sub.toIdentifierName({ ref: auditLogRef, enrichments: noEnrichments, variant: 'main' }))
  })

  assertEquals(toIssues(result, 'RUN_FAILED'), [])
  assertStringIncludes(result.artifacts['src/models/auditlog.generated.txt'], 'def auditlog2 = audit_log()')
  assertEquals(new Set(named), new Set(['auditlog2']))
})

Deno.test('generate.deduplicate - a naming static has the name of the run after the file of the model was given to the host, and while a file renders', () => {
  const model = toModel(FileSnippet, lowerNames)
  const toName = () =>
    model.toIdentifierName({ ref: auditLogRef, enrichments: noEnrichments, variant: 'main' })
  const afterTransform: Record<string, string> = {}
  const atRender: string[] = []

  const rendering = class Rendering extends model {
    override toString(): string {
      atRender.push(toName())

      return super.toString()
    }
  }

  const given: string[] = []
  const givenBeforeLast: string[] = []

  // `Last` reaches no other model: the file of the two models is given before it runs.
  run({
    input: toDocument({
      AuditLog: { type: 'string' },
      audit_log: { type: 'string' },
      Last: { type: 'string' }
    }),
    model,
    onTransform: refName => {
      afterTransform[refName] = toName()

      if (refName === 'Last') {
        givenBeforeLast.push(...given)
      }
    },
    onArtifact: path => given.push(path)
  })

  assertEquals(givenBeforeLast, ['src/models/auditlog.generated.txt'])
  assertEquals(afterTransform.Last, 'auditlog2')

  // A run with no `onArtifact` renders after the generate phase.
  run({ input: nameClash, model: rendering })

  assertEquals(new Set(atRender), new Set(['auditlog2']))
})

Deno.test('generate.deduplicate - the names come from the document: a model keeps its counter when the model before it is left out, and only a model in use has a warning', () => {
  const onlySecond = run({
    input: nameClash,
    model: toModel(FileSnippet, lowerNames),
    settings: { include: [{ models: { audit_log: [] } }] }
  })

  assertEquals(onlySecond.artifacts, {
    'src/models/auditlog.generated.txt': 'def auditlog2 = audit_log()'
  })
  assertEquals(toIssues(onlySecond, 'DUPLICATE_NAME').length, 1)

  const onlyFirst = run({
    input: nameClash,
    model: toModel(FileSnippet, lowerNames),
    settings: { include: [{ models: { AuditLog: [] } }] }
  })

  assertEquals(onlyFirst.artifacts, {
    'src/models/auditlog.generated.txt': 'def auditlog = AuditLog()'
  })
  // The model with the counter is in no output, so nothing is reported.
  assertEquals(toIssues(onlyFirst, 'DUPLICATE_NAME'), [])
})

Deno.test('generate.deduplicate - each variant of a component model has its name from the document, before the run gets to the variant', () => {
  // A generator whose name does not read the variant: the two variants of
  // `AuditLog` and the model `audit_log` ask for one name.
  const model = toModel(FileSnippet, lowerNames)
  const toName = (refName: string, variant: string) =>
    model.toIdentifierName({
      ref: toSchemaComponentRef(refName as RefName),
      enrichments: noEnrichments,
      variant
    })
  const atFirstSubject: string[] = []

  const toRun = (onArtifact?: (path: string, content: string) => void) =>
    run({
      input: nameClash,
      model,
      settings: { enrichments: { models: { AuditLog: { main: {}, second: {} } } } },
      withVariants: true,
      onTransform: () => {
        if (atFirstSubject.length === 0) {
          atFirstSubject.push(toName('AuditLog', 'main'), toName('AuditLog', 'second'), toName('audit_log', 'main'))
        }
      },
      onArtifact
    })

  const plain = toRun()

  assertEquals(toIssues(plain, 'RUN_FAILED'), [])
  assertEquals(atFirstSubject, ['auditlog', 'auditlog2', 'auditlog3'])

  const given: Record<string, string> = {}
  const released = toRun((path, content) => (given[path] = content))

  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
})

Deno.test('generate.deduplicate - a counter does not get the name that a later model asks for', () => {
  // The trap: the first free counter for `pet` is `pet2`, which is the name of the component `Pet2`.
  const numbered = toDocument({
    Pet: { type: 'string' },
    pet: { type: 'string' },
    Pet2: { type: 'string' }
  })

  const result = run({ input: numbered, model: toModel(FileSnippet, ownFiles) })
  const folder = run({ input: numbered, model: toModel(FolderSnippet, ownFiles) })

  assertEquals(result.artifacts['src/models/Pet2.generated.txt'], 'def pet2 = Pet2()')
  // `Pet` and `pet` have paths that differ only in case, so they are one file.
  assertEquals(folder.artifacts, {
    'src/models/Pet.generated.txt': 'def pet = Pet()\n\ndef pet3 = pet()',
    'src/models/Pet2.generated.txt': 'def pet2 = Pet2()'
  })
})

Deno.test('generate.deduplicate - two model generators that share a scope get the same names in a run that gives each file when it is complete', () => {
  const toRun = (onArtifact?: (path: string, content: string) => void) =>
    run({
      input: nameClash,
      model: toModel(FolderSnippet, ownFiles),
      other: toModel(FolderSnippet, { toName: lowerNames.toName, toPath: refName => `@/models/${refName}.other.txt` }, 'others'),
      onArtifact
    })

  const plain = toRun()
  const given: Record<string, string> = {}
  const released = toRun((path, content) => (given[path] = content))

  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  // The trap: such a run takes both generators for each model in turn, and
  // any other run takes all the models of one generator first.
  assertEquals(given, plain.artifacts)
  assertEquals(plain.artifacts['src/models/audit_log.other.generated.txt'], 'def auditlog4 = audit_log()')
})

Deno.test('generate.deduplicate - a warning of the generate phase is kept when the render phase fails', () => {
  brokenModels.add('Holder')

  try {
    const result = run({ input: nameClash, model: toModel(FileSnippet, lowerNames) })

    assertEquals(toIssues(result, 'RUN_FAILED').length, 1)
    assertEquals(toIssues(result, 'DUPLICATE_NAME').length, 1)
  } finally {
    brokenModels.clear()
  }
})

Deno.test('generate.deduplicate - the scope of a name is the language\'s: a folder holds one definition of a name, a file of another language holds its own', () => {
  const inFolder = run({ input: nameClash, model: toModel(FolderSnippet, ownFiles) })

  assertEquals(inFolder.artifacts['src/models/AuditLog.generated.txt'], 'def auditlog = AuditLog()')
  assertEquals(inFolder.artifacts['src/models/audit_log.generated.txt'], 'def auditlog2 = audit_log()')
  assertEquals(toIssues(inFolder, 'DUPLICATE_NAME').length, 1)

  const inFiles = run({ input: nameClash, model: toModel(FileSnippet, ownFiles) })

  assertEquals(inFiles.artifacts['src/models/AuditLog.generated.txt'], 'def auditlog = AuditLog()')
  assertEquals(inFiles.artifacts['src/models/audit_log.generated.txt'], 'def auditlog = audit_log()')
  assertEquals(toIssues(inFiles, 'DUPLICATE_NAME'), [])
})

Deno.test('generate.deduplicate - a run that gives each file when it is complete gives the same bytes', () => {
  const plain = run({ input: nameClash, model: toModel(FileSnippet, lowerNames) })
  const given: Record<string, string> = {}

  const released = run({
    input: nameClash,
    model: toModel(FileSnippet, lowerNames),
    onArtifact: (path, content) => (given[path] = content)
  })

  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
  assertEquals(toIssues(released, 'DUPLICATE_NAME'), toIssues(plain, 'DUPLICATE_NAME'))
})

Deno.test('generate.fileCase - two export paths that differ only in case are one file, in the spelling seen first', () => {
  const result = run({ input: caseClash, model: toModel(FileSnippet, asWritten) })

  assertEquals(toIssues(result, 'RUN_FAILED'), [])

  // The trap: a reference to `Webauthn` with its own spelling would be an
  // import of a file that is not there, on a file system that does not
  // ignore case.
  assertEquals(result.artifacts, {
    'src/models/WebAuthn.generated.txt': 'def WebAuthn = WebAuthn()\n\ndef Webauthn = Webauthn()',
    'src/models/Holder.generated.txt':
      'def Holder = Holder(Webauthn in @/models/WebAuthn.generated.txt, WebAuthn in @/models/WebAuthn.generated.txt)'
  })
})

Deno.test('generate.fileCase - a run that gives each file when it is complete gives the same bytes', () => {
  const plain = run({ input: caseClash, model: toModel(FileSnippet, asWritten) })
  const given: Record<string, string> = {}

  const released = run({
    input: caseClash,
    model: toModel(FileSnippet, asWritten),
    onArtifact: (path, content) => (given[path] = content)
  })

  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
})

Deno.test('generate.fileCase - a path that a model reaches through another model has the same spelling in a run that gives each file when it is complete', () => {
  // The trap: a file plan asks for the paths of what a subject reaches, level
  // by level: `WebAuthn` before `Webauthn`. A run that builds `Holder` first
  // gets to `Webauthn` first, through `A`.
  const nested = toDocument({
    Holder: { type: 'object', properties: { a: schema('A'), x: schema('WebAuthn') } },
    A: { type: 'object', properties: { y: schema('Webauthn') } },
    WebAuthn: { type: 'string' },
    Webauthn: { type: 'string' }
  })

  const plain = run({ input: nested, model: toModel(FileSnippet, asWritten) })
  const given: Record<string, string> = {}

  const released = run({
    input: nested,
    model: toModel(FileSnippet, asWritten),
    onArtifact: (path, content) => (given[path] = content)
  })

  assertEquals(toIssues(released, 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
  assertEquals(Object.keys(plain.artifacts).filter(path => /webauthn/i.test(path)), [
    'src/models/WebAuthn.generated.txt'
  ])
})

Deno.test('generate.fileCase - merge is for export paths: two files that a generator names as written, in two cases, fail the run', () => {
  const result = run({
    input: toDocument({ Pet: { type: 'string' } }),
    model: toModel(FileSnippet, asWritten),
    onTransform: (_refName, context) => {
      context.registerMarkdown({ destinationPath: normalizeWorkspacePath('@/docs/Pets.md'), markdown: 'first page' })
      // The trap: a lookup that ignores case would find the first page and replace it.
      context.registerMarkdown({ destinationPath: normalizeWorkspacePath('@/docs/pets.md'), markdown: 'second page' })
    }
  })
  const [failed] = toIssues(result, 'RUN_FAILED')

  assert(failed !== undefined)
  assertStringIncludes(failed.message, "File '@/docs/pets.md' differs from '@/docs/Pets.md' only in case")
  assertStringIncludes(failed.message, 'joins export paths only')
  assertEquals(result.artifacts, {})
})

Deno.test('generate.fileCase - strict: the second file fails the run, and the error says how to fix the paths', () => {
  const result = run({
    input: caseClash,
    model: toModel(FileSnippet, asWritten),
    generate: { fileCase: 'strict' }
  })
  const [failed] = toIssues(result, 'RUN_FAILED')

  assert(failed !== undefined)
  assertStringIncludes(failed.message, 'only in case')
  assertStringIncludes(failed.message, 'settings.generate.fileCase')
  assertEquals(result.artifacts, {})
})
