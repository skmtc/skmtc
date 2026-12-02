/**
 * `settings.generate`: two models that claim one name, and two export paths
 * that differ only in case (#585).
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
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
import type { GenerateSettings } from '@/types/Settings.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import type { RefName } from '@/types/RefName.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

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

/** A model generator whose definition names its model and each model it refers to, with the path of each. */
const toModel = (base: typeof FileSnippet, { toName, toPath }: Naming) => {
  const Base = toModelProjectionBase<Enrichments>(base, {
    id: 'models',
    toIdentifierName: ({ ref }) => toName(ref.refName),
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref }) => toPath(ref.refName)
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
      return `${this.ref.refName}(${this.refs.join(', ')})`
    }
  }
}

type RunArgs = {
  input: ReturnType<typeof toDocument>
  model: ReturnType<typeof toModel>
  generate?: GenerateSettings
  onTransform?: (refName: string) => void
  onArtifact?: (path: string, content: string) => void
}

const run = ({ input, model, generate, onTransform, onArtifact }: RunArgs) => {
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    models: toModelEntry({
      id: 'models',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [model],
      transform: ({ context, ref }) => {
        context.insertModel(model, ref)
        onTransform?.(ref.refName)
      }
    })
  })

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

Deno.test('generate.deduplicate - a naming static called in a run answers with the name of the run, and with the name of the generator outside one', () => {
  const model = toModel(FileSnippet, lowerNames)
  const ref = toSchemaComponentRef('audit_log' as RefName)
  // Read off its class, as a generator that keeps the static in a variable has it.
  const { toIdentifierName } = model
  const toName = () => toIdentifierName({ ref, enrichments: noEnrichments, variant: 'main' })
  const inRun: Record<string, string> = {}

  run({ input: nameClash, model, onTransform: refName => (inRun[refName] = toName()) })

  // `audit_log` has its counter from the time `AuditLog` had the name: also
  // while `AuditLog` is the subject, before `audit_log` is built.
  assertEquals(inRun, { AuditLog: 'auditlog2', audit_log: 'auditlog2', Holder: 'auditlog2' })
  assertEquals(toName(), 'auditlog')
})

Deno.test('generate.deduplicate - a naming static called first gives the model its name for the whole run', () => {
  const model = toModel(FileSnippet, lowerNames)
  const ref = toSchemaComponentRef('audit_log' as RefName)
  const named: string[] = []

  // The static is asked for `audit_log` before the run has named `AuditLog`.
  const early = class Early extends model {
    constructor(args: ModelProjectionConstructorArgs<Enrichments>) {
      named.push(model.toIdentifierName({ ref, enrichments: noEnrichments, variant: 'main' }))
      super(args)
    }
  }

  const result = run({ input: nameClash, model: early })

  assertEquals(toIssues(result, 'RUN_FAILED'), [])
  assertEquals(new Set(named).size, 1)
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
