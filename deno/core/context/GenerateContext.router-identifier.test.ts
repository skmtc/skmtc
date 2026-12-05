/**
 * The router of `insertNormalizedModel` gets the identifier of the
 * definition that its value is for (#609, #565).
 *
 * In a language where a declaration and a type differ, one router has two
 * answers for an object: the body of a declaration, and a name. The
 * identifier says which: the engine sets it when the value is the value of
 * a definition, and a call that a generator makes itself has none.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assertEquals } from '@std/assert'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { TypeSystemArgs } from '@/types/TypeSystem.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

const lang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

/** The base of the model projection: a snippet of the language of the doubles. */
class LangSnippet extends SnippetBase {
  static lang: Lang = lang

  override toString(): string {
    return ''
  }
}

type RoutedArgs = {
  context: GenerateContextType
  /** What the router rendered: the body of a declaration, or a type. */
  text: string
}

/** The value of a router: its text says which of its two answers the router gave. */
class Routed extends LangSnippet {
  text: string

  constructor({ context, text }: RoutedArgs) {
    super({ context })

    this.text = text
  }

  override toString(): string {
    return this.text
  }
}

/** What each call of the router got as `identifier`: its name, or `undefined`. */
const seen: (string | undefined)[] = []

/**
 * One router with two answers. With an identifier it renders the body of
 * the declaration of that name. With none it renders a type.
 */
const toValue = ({ context, identifier }: TypeSystemArgs<OasSchema>): Routed => {
  seen.push(identifier?.name)

  return new Routed({
    context,
    text: identifier === undefined ? 'object' : `class ${identifier.name} { }`
  })
}

const Base = toModelProjectionBase<Enrichments>(LangSnippet, {
  id: 'models',
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ name }) => `@/models/${name}.txt`
})

class Model extends Base {
  // deno-lint-ignore no-explicit-any
  static schemaToValueFn: any = toValue
  static createIdentifier = (name: string) => new IdentifierBase({ name })

  inline: string
  own: string

  constructor(args: ModelProjectionConstructorArgs<Enrichments>) {
    super(args)

    const { context, ref, settings } = args
    const schema = context.resolveSchemaRefOnce(ref)
    const amount = schema.isRef() || schema.type !== 'object' ? undefined : schema.properties?.amount

    if (amount === undefined || amount.isRef() || amount.type !== 'object') {
      throw new Error('The fixture has an inline object at the property `amount`')
    }

    // The engine calls the router for the value of the definition.
    this.inline = context.insertNormalizedModel(Model, {
      schema: amount,
      fallbackName: `${settings.identifier.name}Amount`,
      destinationPath: settings.exportPath
    }).identifier.name

    // A generator calls its router itself, for a type inside a value.
    this.own = `${toValue({ context, schema: amount, destinationPath: settings.exportPath, required: true })}`
  }

  override toString(): string {
    return `${this.inline}, ${this.own}`
  }
}

const run = () => {
  const stack = {
    models: toModelEntry({
      id: 'models',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [Model],
      transform: ({ context, ref }) => {
        context.insertModel(Model, ref)
      }
    })
  }

  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => stack

  return toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: {
      type: 'oas',
      value: toDocumentObject(
        {
          openapi: '3.0.3',
          info: { title: 'Router', version: '1.0.0' },
          paths: {},
          components: {
            schemas: {
              Transfer: {
                type: 'object',
                properties: { amount: { type: 'object', properties: { value: { type: 'number' } } } }
              }
            }
          }
        },
        'router document'
      )
    },
    settings: { basePath: './src' },
    toGeneratorConfigMap: generators,
    stackTrail: new StackTrail(['router', 'test']),
    startAt: 0,
    silent: true
  })
}

Deno.test('insertNormalizedModel - the router gets the identifier of the definition, and renders the declaration under the fallback name', () => {
  seen.length = 0

  const { artifacts, manifest } = run()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  // The inline object is a declaration under the fallback name, and not an
  // alias of a type. The call that the generator made itself has no
  // identifier, and renders a type.
  assertEquals(artifacts, {
    'src/models/Transfer.generated.txt':
      'def TransferAmount = class TransferAmount { }\n\ndef Transfer = TransferAmount, object'
  })
  assertEquals(seen, ['TransferAmount', undefined])
})
