import { toJsonSchema } from '@/test/toJsonSchema.ts'
/**
 * A run of `toArtifacts` with two neutral generators that write what they
 * read: each operation's JSON, trail, parameters and path item parameters,
 * and each model's JSON and trail. A parsed object that differs changes the
 * bytes of its file.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assertEquals } from '@std/assert'
import { toArtifacts, type TransformArgs } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

/** What a property that is a `$ref` resolves to: a type, or the error resolving it throws. */
const toResolved = (schema: OasSchema | OasRef<'schema'>): string => {
  try {
    return schema.resolve().type
  } catch (error) {
    if (DanglingRefError.is(error)) {
      return 'DanglingRefError'
    }

    throw error
  }
}

/** A model as text: its trail, its JSON and what each property that is a `$ref` resolves to. */
const describeSchema = (schema: OasSchema | OasRef<'schema'>): string => {
  const properties =
    schema.isRef() || schema.type !== 'object'
      ? []
      : Object.entries(schema.properties).flatMap(([name, property]) =>
          property.isRef() ? [`${name}: ${toResolved(property)}`] : []
        )

  return [schema.stackTrail.toString(), JSON.stringify(toJsonSchema(schema, { resolve: false })), ...properties].join(
    '\n'
  )
}

const ModelBase = toModelProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'models',
  toIdentifierName: ({ ref }) => `${ref.refName}Model`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.txt`)
})

class ModelDump extends ModelBase {
  text: string

  constructor(args: ModelProjectionConstructorArgs<Enrichments>) {
    super(args)

    this.text = describeSchema(args.context.resolveSchemaRefOnce(args.ref))
  }

  override toString(): string {
    return this.text
  }
}

/** The name of each effective parameter, or the `$ref` of one that names nothing. */
const toParameterNames = (operation: OasOperation): string[] =>
  operation.toEffectiveParameters().map(parameter => {
    try {
      return parameter.resolve().name
    } catch (error) {
      if (DanglingRefError.is(error)) {
        return `${parameter.isRef() ? parameter.$ref : parameter.name} (unresolved)`
      }

      throw error
    }
  })

const OperationBase = toOasOperationProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'operations',
  toIdentifierName: ({ operation }) => `${operation.method}${operation.path.replaceAll('/', '_')}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`@/operations${operation.path}.${operation.method}.txt`)
})

class OperationDump extends OperationBase {
  text: string

  constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
    super(args)

    const { operation, context } = args
    const response = operation.toSuccessResponse()?.resolve().toSchema()
    const pathParameters = (operation.pathItem?.parameters ?? []).map(parameter =>
      parameter.isRef() ? parameter.$ref : `${parameter.name} in ${parameter.location}`
    )

    // The operation inserts the model of its response, so the plan holds the model's file for it.
    const model = response?.isRef() === true ? context.insert({ projection: ModelDump, ref: response }).toName() : 'none'

    this.text = [
      operation.stackTrail.toString(),
      // `toJSON`, not `toJsonSchema`: that keys the parameters, which a loop of `$ref`s cannot.
      JSON.stringify(operation),
      `parameters: ${toParameterNames(operation).join(', ')}`,
      `path item parameters: ${pathParameters.join(', ')}`,
      `model: ${model}`
    ].join('\n')
  }

  override toString(): string {
    return this.text
  }
}

/**
 * A projection whose file is named by the operation's success response code,
 * so its `toExportPath` reads `operation.responses`. Operations with the
 * same code share a file. `onExportPath` gets each operation it is asked for.
 */
const toResponsesDump = (onExportPath: (operation: OasOperation) => void) => {
  const ResponsesBase = toOasOperationProjectionBase<Enrichments>(NeutralSnippet, {
    id: 'responses',
    toIdentifierName: ({ operation }) => `responses_${operation.method}${operation.path.replaceAll('/', '_')}`,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ operation, toWorkspacePath }) => {
      onExportPath(operation)

      return toWorkspacePath(`@/responses/${operation.toSuccessResponseCode() ?? 'none'}.txt`)
    }
  })

  return class ResponsesDump extends ResponsesBase {
    text: string

    constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
      super(args)

      this.text = `${args.operation.method} ${args.operation.path}`
    }

    override toString(): string {
      return this.text
    }
  }
}

export type RunArgs = {
  document: OpenAPIV3.Document
  settings?: ClientSettings
  onArtifact?: (path: string, content: string) => void
  /** Frames of the run's trail. */
  frames?: string[]
  /** Called by both operation generators, with the generator's id. */
  onOperation?: (args: { id: string; operation: OasOperation; context: GenerateContextType }) => void
  onModel?: (args: { ref: RefParts; context: GenerateContextType }) => void
  /**
   * Adds a third operation generator, `responses`, whose `toExportPath`
   * reads the operation's responses (`toResponsesDump`), and calls this with
   * each operation that `toExportPath` is asked for.
   */
  onResponsesExportPath?: (operation: OasOperation) => void
  inspect?: boolean
}

/** The arguments of a run of `document`, for `toArtifacts` and for `toArtifactsSteps`. */
export const toTransformArgs = ({
  document,
  settings,
  frames = ['TEST'],
  onOperation,
  onModel,
  onResponsesExportPath,
  inspect
}: Omit<RunArgs, 'onArtifact'>): Omit<TransformArgs, 'onArtifact'> => {
  const ResponsesDump = onResponsesExportPath === undefined ? undefined : toResponsesDump(onResponsesExportPath)

  const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    models: toModelEntry({
      id: 'models',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [ModelDump],
      transform: ({ context, ref }) => {
        onModel?.({ ref, context })
        context.insert({ projection: ModelDump, ref: ref })
      }
    }),
    // @ts-expect-error see above
    operations: toOasOperationEntry({
      id: 'operations',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [OperationDump, ModelDump],
      transform: ({ context, operation }) => {
        onOperation?.({ id: 'operations', operation, context })
        context.insert({ projection: OperationDump, operation })
      }
    }),
    // @ts-expect-error see above
    watch: toOasOperationEntry({
      id: 'watch',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [],
      transform: ({ context, operation }) => {
        onOperation?.({ id: 'watch', operation, context })
      }
    }),
    ...(ResponsesDump === undefined
      ? {}
      : {
          responses: toOasOperationEntry({
            id: 'responses',
            toEnrichmentSchema: () => emptyEnrichmentSchema,
            projections: [ResponsesDump],
            transform: ({ context, operation }) => {
              context.insert({ projection: ResponsesDump, operation })
            }
          })
        })
  })

  return {
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: document },
    settings,
    toGeneratorConfigMap: generators,
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(frames),
    inspect
  }
}

export const run = ({ onArtifact, ...args }: RunArgs) => toArtifacts({ ...toTransformArgs(args), onArtifact })

export type Issue = { level: string; type: string; location: string; message: string }

export const toIssues = (result: ReturnType<typeof run>): Issue[] =>
  result.manifest.parseIssues.map(({ level, type, location, message }) => ({ level, type, location, message }))

/**
 * Runs `document` without `onArtifact` and with it, and checks that the two
 * runs give the same files with the same bytes, and the same issues in the
 * same order. Returns the files and the issues.
 */
export const runBothWays = (args: Omit<RunArgs, 'onArtifact'>): { files: Record<string, string>; issues: Issue[] } => {
  const plain = run(args)
  const given: Record<string, string> = {}
  const released = run({ ...args, onArtifact: (path, content) => (given[path] = content) })
  const issues = toIssues(plain)

  assertEquals(issues.filter(({ type }) => type === 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
  assertEquals(toIssues(released), issues)

  return { files: given, issues }
}

/** The checks of `runBothWays`. Returns the files. */
export const assertSameBothWays = (args: Omit<RunArgs, 'onArtifact'>): Record<string, string> => runBothWays(args).files

/** A JSON round trip: documents in the wild hold entries the parser's input type does not allow. */
export const toDocument = (value: unknown): OpenAPIV3.Document =>
  toDocumentObject(JSON.parse(JSON.stringify(value)), 'test document')
