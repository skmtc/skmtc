/**
 * The file plan says, before a run, which subjects hold each file. These
 * tests build a plan as a run would: a document read by the real parser,
 * `Reach` from that parse, the subjects of the parsed document, and entries
 * that list their projections.
 */
import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { ModelSubject, OasOperationSubject, type PlannedSubject } from '@/context/Subject.ts'
import type { FilePlan } from '@/context/FilePlan.ts'
import type { DeclaredOasOperationProjection, DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import type { ToOasOperationExportPathArgs } from '@/dsl/operation/oas/types.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import * as v from 'valibot'
import type { ClientSettings } from '@/types/Settings.ts'

const schema = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (name: string) => ({ description: 'ok', content: { 'application/json': { schema: schema(name) } } })

// Order -> Customer -> Address, and Customer -> Order back. Tag stands alone.
const document = {
  openapi: '3.0.3',
  info: { title: 'Plan', version: '1.0.0' },
  paths: {
    '/orders': { get: { responses: { '200': json('Order') } } },
    '/tags': { get: { responses: { '200': json('Tag') } } },
    '/ping': { get: { responses: { '204': { description: 'ok' } } } }
  },
  components: {
    schemas: {
      Order: { type: 'object', properties: { customer: schema('Customer') } },
      Customer: { type: 'object', properties: { address: schema('Address'), last: schema('Order') } },
      Address: { type: 'object' },
      Tag: { type: 'string' }
    }
  }
}

/** A model projection as an entry declares it: one file for each model. */
const modelFiles: DeclaredProjection = {
  id: 'models',
  type: 'model',
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.ts`)
}

/** An operation projection as an entry declares it: one file for each variant of each operation. */
const operationFiles: DeclaredProjection = {
  id: 'operations',
  type: 'oasOperation',
  toExportPath: ({ operation, variant, toWorkspacePath }) => toWorkspacePath(`@/operations${operation.path}.${variant}.ts`)
}

/** Takes any enrichments: the plan parses them, and most of these tests are not about their values. */
const anyEnrichmentSchema = v.object({ subject: v.unknown(), generator: v.unknown(), stack: v.unknown() })

type ToPlaceholderEntryArgs = {
  id: string
  type: DeclaredProjection['type']
  schema: v.GenericSchema
}

/** An entry that inserts nothing, for a projection of this type. */
const toPlaceholderEntry = ({ id, type, schema }: ToPlaceholderEntryArgs) => {
  const config = { id, toEnrichmentSchema: () => schema, transform: () => {} }

  switch (type) {
    case 'model':
      return toModelEntry(config)
    case 'oasOperation':
      return toOasOperationEntry(config)
    case 'webhook':
      return toWebhookEntry(config)
    default: {
      const _exhaustive: never = type
      throw new Error(`Invalid projection type: ${_exhaustive}`)
    }
  }
}

/** `peerSchema` is the schema of each entry that is not `models` or `operations`. */
const toEntries = (
  operationProjections: DeclaredProjection[],
  peerSchema: v.GenericSchema = anyEnrichmentSchema
) => ({
  models: toModelEntry({
    id: 'models',
    toEnrichmentSchema: () => anyEnrichmentSchema,
    projections: [modelFiles],
    transform: () => {}
  }),
  operations: toOasOperationEntry({
    id: 'operations',
    toEnrichmentSchema: () => anyEnrichmentSchema,
    projections: operationProjections,
    transform: () => {}
  }),
  // A generator whose projection an entry declares must be in the stack, with
  // an entry of the type of its projections.
  ...Object.fromEntries(
    operationProjections
      .filter(({ id }) => id !== 'models' && id !== 'operations')
      .map(({ id, type }) => [id, toPlaceholderEntry({ id, type, schema: peerSchema })])
  )
})

type Planned = {
  plan: FilePlan
  context: GenerateContext
  operation: (path: string) => PlannedSubject
  model: (name: string) => PlannedSubject
  subjects: PlannedSubject[]
}

type ToPlannedArgs = {
  settings?: ClientSettings
  operationProjections?: DeclaredProjection[]
  /** The schema of each peer's entry; any enrichments when absent. */
  peerSchema?: v.GenericSchema
  /** The document to plan; the one above when absent. */
  source?: Record<string, unknown>
}

const toPlanned = ({
  settings,
  operationProjections = [operationFiles, modelFiles],
  peerSchema,
  source = document
}: ToPlannedArgs = {}): Planned => {
  const logger = log.getLogger('file-plan-test')
  // @ts-expect-error a test document is not typed as an OpenAPI document
  const parseContext = new ParseContext({ input: { type: 'oas', value: source }, logger, silent: true })
  const parsed = parseContext.parse(new StackTrail(['test']))

  if (parsed.type !== 'oas') {
    throw new Error('The test document is OpenAPI')
  }

  const entries = toEntries(operationProjections, peerSchema)

  const context = new GenerateContext({
    document: parsed,
    settings,
    logger,
    captureCurrentResult: () => {},
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    toGeneratorConfigMap: () => entries
  })

  const operations = new Map(
    parsed.value.operations.map(operation => [operation.path, new OasOperationSubject(operation)])
  )
  const models = new Map(
    [...(parsed.value.components?.toSchemasRefNames() ?? [])].map(refName => [
      `${refName}`,
      new ModelSubject(toSchemaComponentRef(refName))
    ])
  )
  const subjects = [...operations.values(), ...models.values()]
  const find = (subject: PlannedSubject | undefined, name: string): PlannedSubject => {
    if (subject === undefined) {
      throw new Error(`The test document has no '${name}'`)
    }

    return subject
  }

  return {
    plan: context.toFilePlan({ subjects, reach: parseContext.toReach() }),
    context,
    operation: path => find(operations.get(path), path),
    model: name => find(models.get(name), name),
    subjects
  }
}

const modelFile = (name: string) => `@/models/${name}.generated.ts`
const operationFile = (path: string, variant = 'main') => `@/operations${path}.${variant}.generated.ts`
const sorted = (paths: readonly string[]) => [...paths].sort()

Deno.test('FilePlan - an operation holds its own file, and the files of the models it names and of what they reach', () => {
  const { plan, operation } = toPlanned()

  assertEquals(
    sorted(plan.filesOf(operation('/orders'))),
    sorted([operationFile('/orders'), modelFile('Order'), modelFile('Customer'), modelFile('Address')])
  )
  assertEquals(sorted(plan.filesOf(operation('/tags'))), sorted([operationFile('/tags'), modelFile('Tag')]))
  assertEquals(plan.filesOf(operation('/ping')), [operationFile('/ping')])
})

Deno.test('FilePlan - a model holds its own file and the files of the models it reaches', () => {
  const { plan, model } = toPlanned()

  assertEquals(plan.filesOf(model('Address')), [modelFile('Address')])
  assertEquals(
    sorted(plan.filesOf(model('Customer'))),
    sorted([modelFile('Customer'), modelFile('Order'), modelFile('Address')])
  )
})

// The trap: a file is complete when the LAST subject that holds it has run.
// Tag's file is held by the model Tag and by the operation that names it.
Deno.test('FilePlan - finish gives a file when the last subject that holds it has run, and not before', () => {
  const { plan, operation, model } = toPlanned()

  assertEquals(plan.finish(model('Tag')), [])
  assertEquals(sorted(plan.finish(operation('/tags'))), sorted([operationFile('/tags'), modelFile('Tag')]))
  assertEquals(plan.finish(operation('/ping')), [operationFile('/ping')])
})

// The models of a cycle hold each other's files, so none is given before
// the last of them, and of the operations that name them, has run.
Deno.test('FilePlan - the files of a cycle are given when the last model of it has run', () => {
  const { plan, operation, model } = toPlanned()

  assertEquals(plan.finish(operation('/orders')), [operationFile('/orders')])
  assertEquals(plan.finish(model('Order')), [])
  assertEquals(plan.finish(model('Address')), [])
  assertEquals(
    sorted(plan.finish(model('Customer'))),
    sorted([modelFile('Order'), modelFile('Customer'), modelFile('Address')])
  )
})

for (const order of ['document order', 'reverse order']) {
  Deno.test(`FilePlan - every file is given one time when every subject has run, in ${order}`, () => {
    const { plan, subjects } = toPlanned()
    const ordered = order === 'document order' ? subjects : [...subjects].reverse()
    const given = ordered.flatMap(subject => plan.finish(subject))

    assertEquals(
      sorted(given),
      sorted([
        ...['/orders', '/tags', '/ping'].map(path => operationFile(path)),
        ...['Order', 'Customer', 'Address', 'Tag'].map(modelFile)
      ])
    )
  })
}

// The trap: two generators can write one file, as gen-zod and gen-typescript
// do. The file is one file in the plan, and it is given one time.
Deno.test('FilePlan - two projections that map a model to one file hold one file', () => {
  const sameFile: DeclaredProjection = { ...modelFiles, id: 'types' }
  const { plan, operation, model } = toPlanned({ operationProjections: [operationFiles, modelFiles, sameFile] })

  assertEquals(sorted(plan.filesOf(operation('/tags'))), sorted([operationFile('/tags'), modelFile('Tag')]))
  assertEquals(plan.finish(model('Tag')), [])
  assertEquals(sorted(plan.finish(operation('/tags'))), sorted([operationFile('/tags'), modelFile('Tag')]))
})

Deno.test('FilePlan - each variant in a subject\'s enrichments has its own file', () => {
  const { plan, operation } = toPlanned({
    settings: { enrichments: { operations: { '/ping': { get: { main: {}, other: {} } } } } }
  })

  assertEquals(
    sorted(plan.filesOf(operation('/ping'))),
    sorted([operationFile('/ping', 'main'), operationFile('/ping', 'other')])
  )
})

// The run reports a static that throws, where it happens. The plan leaves
// that file out and counts it, and it still plans the rest.
Deno.test('FilePlan - a projection whose static throws is left out for that subject, and counted', () => {
  const throwsForTags: DeclaredProjection = {
    id: 'operations',
    type: 'oasOperation',
    toExportPath: ({ operation, variant, toWorkspacePath }) => {
      if (operation.path === '/tags') {
        throw new Error('no path for /tags')
      }

      return toWorkspacePath(`@/operations${operation.path}.${variant}.ts`)
    }
  }

  const { plan, operation } = toPlanned({ operationProjections: [throwsForTags, modelFiles] })

  assertEquals(plan.unanswered, 1)
  assertEquals(plan.filesOf(operation('/tags')), [modelFile('Tag')])
  assertEquals(plan.filesOf(operation('/ping')), [operationFile('/ping')])
})

Deno.test('FilePlan - a model projection whose static throws is counted one time', () => {
  const throwsForTag: DeclaredProjection = {
    id: 'models',
    type: 'model',
    toExportPath: ({ ref, toWorkspacePath }) => {
      if (ref.refName === 'Tag') {
        throw new Error('no path for Tag')
      }

      return toWorkspacePath(`@/models/${ref.refName}.ts`)
    }
  }

  const { plan, model } = toPlanned({ operationProjections: [operationFiles, throwsForTag] })

  assertEquals(plan.unanswered, 1)
  assertEquals(plan.filesOf(model('Tag')), [modelFile('Tag')])
})

// The run runs each variant on its own, so a variant whose static throws
// leaves out its own file and not the files of the other variants.
Deno.test('FilePlan - a variant whose static throws is left out, and the other variants are planned', () => {
  const throwsForOther: DeclaredProjection = {
    id: 'operations',
    type: 'oasOperation',
    toExportPath: ({ operation, variant, toWorkspacePath }) => {
      if (variant === 'other') {
        throw new Error('no path for other')
      }

      return toWorkspacePath(`@/operations${operation.path}.${variant}.ts`)
    }
  }

  const { plan, operation } = toPlanned({
    settings: { enrichments: { operations: { '/ping': { get: { main: {}, other: {} } } } } },
    operationProjections: [throwsForOther, modelFiles]
  })

  assertEquals(plan.unanswered, 1)
  assertEquals(plan.filesOf(operation('/ping')), [operationFile('/ping', 'main')])
})

/**
 * An operation projection as {@link operationFiles}, with each subject and
 * variant its `toExportPath` is asked for.
 */
const toCountedOperationFiles = () => {
  const asked: string[] = []
  const projection: DeclaredOasOperationProjection = {
    id: 'operations',
    type: 'oasOperation',
    toExportPath: ({ operation, variant, toWorkspacePath }) => {
      asked.push(`${operation.path} ${variant}`)

      return toWorkspacePath(`@/operations${operation.path}.${variant}.ts`)
    }
  }

  return { asked, projection }
}

const pingVariants: ClientSettings = { enrichments: { operations: { '/ping': { get: { main: {}, other: {} } } } } }

// A generator's projections extend one base and inherit its statics, so a
// copy of an object with the same functions stands for a second projection.
Deno.test('FilePlan - projections with the same id and statics are asked one time for each subject and variant', () => {
  const operations = toCountedOperationFiles()
  const askedModels: string[] = []
  const models: DeclaredProjection = {
    id: 'twins',
    type: 'model',
    toExportPath: ({ ref, toWorkspacePath }) => {
      askedModels.push(ref.refName)

      return toWorkspacePath(`@/models/${ref.refName}.ts`)
    }
  }

  const { plan, operation, subjects } = toPlanned({
    settings: pingVariants,
    operationProjections: [operations.projection, { ...operations.projection }, models, { ...models }]
  })

  assertEquals(sorted(operations.asked), sorted(['/orders main', '/tags main', '/ping main', '/ping other']))
  assertEquals(sorted(askedModels), sorted(['Order', 'Customer', 'Address', 'Tag']))
  assertEquals(
    sorted(plan.filesOf(operation('/orders'))),
    sorted([operationFile('/orders'), modelFile('Order'), modelFile('Customer'), modelFile('Address')])
  )
  assertEquals(
    sorted(plan.filesOf(operation('/ping'))),
    sorted([operationFile('/ping'), operationFile('/ping', 'other')])
  )
  assertEquals(
    sorted(subjects.flatMap(subject => plan.finish(subject))),
    sorted([
      ...['/orders', '/tags', '/ping'].map(path => operationFile(path)),
      operationFile('/ping', 'other'),
      ...['Order', 'Customer', 'Address', 'Tag'].map(modelFile)
    ])
  )
})

// A file is given at the last hold on it. The second projection of the first
// group comes after `between`, so its file is given after that one's.
Deno.test('FilePlan - finish gives files in the order of the declared projections, not of their groups', () => {
  const between: DeclaredProjection = {
    id: 'operations',
    type: 'oasOperation',
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`@/between${operation.path}.ts`)
  }
  const { plan, operation } = toPlanned({ operationProjections: [operationFiles, between, { ...operationFiles }] })

  assertEquals(plan.finish(operation('/ping')), ['@/between/ping.generated.ts', operationFile('/ping')])
})

Deno.test('FilePlan - projections with the same id and another toExportPath are each asked', () => {
  const first = toCountedOperationFiles()
  const askedSecond: string[] = []
  const second: DeclaredOasOperationProjection = {
    ...first.projection,
    toExportPath: ({ operation, toWorkspacePath }) => {
      askedSecond.push(operation.path)

      return toWorkspacePath(`@/second${operation.path}.ts`)
    }
  }

  const { plan, operation } = toPlanned({ operationProjections: [first.projection, second] })

  assertEquals(sorted(first.asked), sorted(['/orders main', '/tags main', '/ping main']))
  assertEquals(sorted(askedSecond), sorted(['/orders', '/tags', '/ping']))
  assertEquals(
    sorted(plan.filesOf(operation('/ping'))),
    sorted([operationFile('/ping'), '@/second/ping.generated.ts'])
  )
})

// A getter that makes its function when read is equal to no other, itself
// included: the projection is a group of its own.
Deno.test('FilePlan - a projection whose static is a new function at each read is asked', () => {
  const readAnew: DeclaredProjection = {
    id: 'operations',
    type: 'oasOperation',
    get toExportPath() {
      return ({ operation, toWorkspacePath }: ToOasOperationExportPathArgs<unknown, unknown>) =>
        toWorkspacePath(`@/anew${operation.path}.ts`)
    }
  }
  const { plan, operation } = toPlanned({ operationProjections: [operationFiles, readAnew] })

  assertEquals(
    sorted(plan.filesOf(operation('/ping'))),
    sorted([operationFile('/ping'), '@/anew/ping.generated.ts'])
  )
})

// The id is where a projection's enrichments are, and so its variants.
Deno.test('FilePlan - projections with the same statics and another id are each asked', () => {
  const operations = toCountedOperationFiles()
  const { plan, operation } = toPlanned({
    settings: pingVariants,
    operationProjections: [{ ...operations.projection, id: 'plain' }, operations.projection]
  })

  assertEquals(
    sorted(operations.asked),
    sorted([
      ...['/orders main', '/tags main', '/ping main'],
      ...['/orders main', '/tags main', '/ping main', '/ping other']
    ])
  )
  assertEquals(
    sorted(plan.filesOf(operation('/ping'))),
    sorted([operationFile('/ping'), operationFile('/ping', 'other')])
  )
})

// `unanswered` is a count for each declared projection, asked or not.
Deno.test('FilePlan - a static that throws is counted one time for each projection of its group', () => {
  const asked: string[] = []
  const throwsForTags: DeclaredProjection = {
    id: 'operations',
    type: 'oasOperation',
    toExportPath: ({ operation, variant, toWorkspacePath }) => {
      asked.push(operation.path)

      if (operation.path === '/tags') {
        throw new Error('no path for /tags')
      }

      return toWorkspacePath(`@/operations${operation.path}.${variant}.ts`)
    }
  }

  const { plan, operation } = toPlanned({
    operationProjections: [throwsForTags, { ...throwsForTags }, modelFiles]
  })

  assertEquals(asked.filter(path => path === '/tags'), ['/tags'])
  assertEquals(plan.unanswered, 2)
  assertEquals(plan.filesOf(operation('/tags')), [modelFile('Tag')])
  assertEquals(plan.filesOf(operation('/ping')), [operationFile('/ping')])
})

Deno.test('FilePlan - variants with no main are counted one time for each projection of a group', () => {
  const { plan, operation } = toPlanned({
    settings: { enrichments: { operations: { '/ping': { get: { other: {} } } } } },
    operationProjections: [operationFiles, { ...operationFiles }]
  })

  assertEquals(plan.unanswered, 2)
  assertEquals(plan.filesOf(operation('/ping')), [])
})

const pointer = '#/components/schemas/Pet/properties/tag'

/** An operation that names a model that is no component: the run does not take it as a subject. */
const pointerDocument = {
  openapi: '3.0.3',
  info: { title: 'Pointer', version: '1.0.0' },
  paths: {
    '/tag': {
      get: {
        responses: {
          '200': { description: 'ok', content: { 'application/json': { schema: { $ref: pointer } } } }
        }
      }
    }
  },
  components: {
    schemas: { Pet: { type: 'object', properties: { tag: { type: 'string' } } } }
  }
}

// A `$ref` to a place inside a schema gives a model that is no component.
// Its enrichments are at its whole pointer, as the run reads them.
Deno.test('FilePlan - a model that is no component reads its variants at its whole pointer', () => {
  const variantFiles: DeclaredProjection = {
    id: 'variants',
    type: 'model',
    toExportPath: ({ ref, variant, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.${variant}.ts`)
  }

  const { plan, operation } = toPlanned({
    source: pointerDocument,
    settings: { enrichments: { variants: { [pointer]: { main: {}, admin: {} } } } },
    operationProjections: [operationFiles, variantFiles]
  })

  assertEquals(plan.unanswered, 0)
  assertEquals(
    sorted(plan.filesOf(operation('/tag'))),
    sorted([
      operationFile('/tag'),
      modelFile('tag'),
      '@/models/tag.main.generated.ts',
      '@/models/tag.admin.generated.ts'
    ])
  )
})

Deno.test('FilePlan - a generator that settings.skip names whole adds no file to the plan', () => {
  const { plan, operation, model } = toPlanned({
    settings: { skip: ['models'] },
    operationProjections: [operationFiles]
  })

  assertEquals(plan.filesOf(model('Tag')), [])
  assertEquals(plan.filesOf(operation('/tags')), [operationFile('/tags')])
})

Deno.test('FilePlan - a subject that has run, or that the plan was not given, holds nothing', () => {
  const { plan, operation, context } = toPlanned()

  if (context.document.type !== 'oas') {
    throw new Error('The test document is OpenAPI')
  }

  plan.finish(operation('/ping'))

  assertEquals(plan.finish(operation('/ping')), [])
  assertEquals(plan.filesOf(operation('/ping')), [])
  assertEquals(plan.finish(new OasOperationSubject(context.document.value.operations[0])), [])
})

// The trap: every read of an enrichment counts as a use in the run's audit.
// The plan reads for a projection that the run may never insert. Here
// `peer` is only in a list, and its values are for a model that is no
// component. The run takes only components as subjects, so only the plan
// reads those values: the run must still say that nothing used them.
Deno.test('FilePlan - building the plan leaves the warnings of the run as they are', () => {
  const peer: DeclaredProjection = { ...modelFiles, id: 'peer' }
  const settings: ClientSettings = { enrichments: { peer: { [pointer]: { main: {} } } } }
  const toWarnings = (context: GenerateContext) =>
    context.toArtifacts(new StackTrail(['test'])).enrichmentWarnings.map(({ type, path }) => ({ type, path }))

  const planned = toPlanned({
    source: pointerDocument,
    settings,
    operationProjections: [operationFiles, peer]
  })
  const unplanned = new GenerateContext({
    document: planned.context.document,
    settings,
    logger: log.getLogger('file-plan-test'),
    captureCurrentResult: () => {},
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    toGeneratorConfigMap: () => toEntries([operationFiles, peer])
  })

  assertEquals(toWarnings(planned.context), [{ type: 'UNCONSUMED_ENRICHMENT', path: ['peer', pointer] }])
  assertEquals(toWarnings(planned.context), toWarnings(unplanned))
})

// A projection that is only in a list is never inserted, so the run never
// parses its enrichments. The plan does, and must keep none of the warnings
// that parse reports.
Deno.test('FilePlan - building the plan keeps no warning that a projection the run does not insert reports', () => {
  const peerSchema = v.object({
    subject: v.optional(v.object({ known: v.optional(v.string()) })),
    generator: v.undefined(),
    stack: v.undefined()
  })
  const peer: DeclaredProjection = {
    id: 'peer',
    type: 'model',
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.ts`)
  }
  const settings: ClientSettings = { enrichments: { peer: { Tag: { main: { extra: 1 } } } } }
  const toWarnings = (context: GenerateContext) =>
    context.toArtifacts(new StackTrail(['test'])).enrichmentWarnings.map(({ type, path }) => ({ type, path }))

  const planned = toPlanned({ settings, operationProjections: [operationFiles, peer], peerSchema })
  const unplanned = new GenerateContext({
    document: planned.context.document,
    settings,
    logger: log.getLogger('file-plan-test'),
    captureCurrentResult: () => {},
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    toGeneratorConfigMap: () => toEntries([operationFiles, peer], peerSchema)
  })

  assertEquals(toWarnings(planned.context), toWarnings(unplanned))
})

// A projection with no file is written in an Index, which no entry lists. The
// file of the Index can be any file of the plan, so no file is given before
// the last operation that can insert into it.
Deno.test('FilePlan - a declared projection with no file holds every file until its last subject has run', () => {
  const member: DeclaredOasOperationProjection = {
    id: 'operations',
    type: 'oasOperation',
    hasFile: false,
    toExportPath: () => {
      throw new Error('The projection has no file of its own.')
    }
  }
  const { plan, model, operation } = toPlanned({ operationProjections: [member, modelFiles] })

  assertEquals(plan.unanswered, 0)
  assertEquals(plan.finish(model('Tag')), [])
  assertEquals(plan.finish(operation('/tags')), [])
  assertEquals(plan.finish(operation('/orders')), [])
  assertEquals(plan.finish(operation('/ping')), [modelFile('Tag')])
  assertEquals(plan.finish(model('Address')), [])
})
