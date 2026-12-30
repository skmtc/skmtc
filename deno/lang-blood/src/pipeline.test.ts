/**
 * The language seam through the real engine: a model with what its value
 * says about its declaration, a type with a trait, and an Index service
 * that gets a function for each operation.
 */
import { emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { GenerateContext } from '@skmtc/core/GenerateContext'
import { nothing, Present } from '@skmtc/core/Nothing'
import { OasDocument } from '@skmtc/core/OasDocument'
import { OasInfo } from '@skmtc/core/OasInfo'
import { OasOperation } from '@skmtc/core/OasOperation'
import { toSchemaComponentRef } from '@skmtc/core/refFns'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import type { EmptyEnrichments } from '@skmtc/core/Enrichments'
import type { GeneratorEntry, GeneratorsMapContainer } from '@skmtc/core/GeneratorType'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { RefName } from '@skmtc/core/RefName'
import type { IndexConstructorArgs } from '@skmtc/core/toIndexBase'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { Logger } from '@std/log'
import { assertEquals } from '@std/assert'
import { BloodAttribute } from '@/src/BloodAttribute.ts'
import { BloodBlock } from '@/src/BloodBlock.ts'
import { blood } from '@/src/BloodLang.ts'
import { BloodField } from '@/src/BloodMember.ts'
import { BloodName } from '@/src/BloodName.ts'
import { BloodStringLiteral } from '@/src/BloodStringLiteral.ts'
import { BloodTraitImpl } from '@/src/BloodTraitImpl.ts'
import { toBloodModelProjectionBase } from '@/src/toBloodModelProjectionBase.ts'
import { toBloodIndexBase } from '@/src/toBloodIndexBase.ts'
import { toBloodOasOperationProjectionBase } from '@/src/toBloodOasOperationProjectionBase.ts'
import { fillers } from '@skmtc/core/testing'

const ID = '@test/gen-blood'
const MODELS_ID = '@test/gen-blood-models'

/**
 * The stack of this test: an entry, which transforms nothing, for each
 * generator whose projections the test inserts.
 */
const toStack = () => {
  const stack: Record<string, GeneratorEntry<unknown>> = {
    [MODELS_ID]: toModelEntry({
      id: MODELS_ID,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    }),
    [ID]: toOasOperationEntry({
      id: ID,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    })
  }

  // One test stack serves every enrichment type the run asks for, so the
  // type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}

const toOperation = (method: 'get' | 'post', path: string) =>
  new OasOperation({ ...fillers.OasOperation, path, method, tags: ['Cakes'], responses: {} })

const toContext = (operations: OasOperation[] = []) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations
      })
    },
    settings: { basePath: './cake-shop', generatedSuffix: '' },
    logger: new Logger('test', 'CRITICAL'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStack()
  })

const ModelBase = toBloodModelProjectionBase<EmptyEnrichments>({
  id: MODELS_ID,
  toIdentifierName: ({ ref }) => new BloodName(ref.refName).toType(),
  toIdentifierType: () => ({ type: 'struct' }),
  toExportPath: ({ ref, toWorkspacePath }) =>
    toWorkspacePath(`@/${new BloodName(ref.refName).toFileName()}.blood`)
})

class MoneyModel extends ModelBase {
  override toString(): string {
    return '{}'
  }
}

class CakeModel extends ModelBase {
  description = new Present('A cake.')
  attributes = [new BloodAttribute({ name: 'derive', arguments: ['Eq'] })]
  implementations = [
    new BloodTraitImpl({ trait: 'Show', body: new BloodBlock(['fn show(x: Self) -> str { "cake" }']) })
  ]
  fields: BloodBlock

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    // A model in another file of the folder: Blood reads its name with no import.
    const price = this.insert({ projection: MoneyModel, ref: toSchemaComponentRef('Money' as RefName) })

    this.fields = new BloodBlock([
      new BloodField({
        name: 'price',
        type: price.toName(),
        description: nothing,
        attribute: nothing,
        defaultValue: nothing
      })
    ])
  }

  override toString(): string {
    return `${this.fields}`
  }
}

Deno.test('a model has its comment, its attributes and its traits, and no import', () => {
  const context = toContext()

  context.insert({ projection: CakeModel, ref: toSchemaComponentRef('Cake' as RefName) })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/cake.blood'))}`,
    `// Code generated by Skmtc. DO NOT EDIT.

namespace cake_shop

/// A cake.
@derive(Eq)
pub struct Cake {
    pub price: Money,
}

impl Show for Cake {
    fn show(x: Self) -> str { "cake" }
}
`
  )
})

Deno.test('a description argument comes before the description of the value', () => {
  const context = toContext()
  const identifier = blood.toIdentifier({ name: 'Cake', type: 'struct' })

  assertEquals(
    `${blood.toDefinition({ context, identifier, value: '{}', description: new Present('A cake.') })}`,
    '/// A cake.\npub struct Cake {}'
  )
  assertEquals(`${blood.toDefinition({ context, identifier, value: '{}', description: nothing })}`, 'pub struct Cake {}')
})

const ServiceBase = toBloodIndexBase<GeneratedValue>({
  id: ID,
  toIdentifierName: () => 'CakesApi',
  toIdentifierType: () => ({ type: 'service' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/cakes_api.blood')
})

class CakesService extends ServiceBase {
  functions: BloodBlock

  constructor(args: IndexConstructorArgs) {
    super(args)

    this.functions = new BloodBlock(this.definitions, { separator: '\n\n' })
  }

  override toString(): string {
    return `${this.functions}`
  }
}

const FunctionBase = toBloodOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new BloodName(`${operation.method} cakes`).toParameter(),
  toIdentifierType: () => ({ type: 'fn' })
})

class CakesFunction extends FunctionBase {
  attributes: BloodAttribute[]

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.attributes = [
      new BloodAttribute({
        name: `http.${this.operation.method}`,
        arguments: [new BloodStringLiteral(this.operation.path)]
      })
    ]
  }

  override toString(): string {
    return '() -> ()'
  }
}

Deno.test('each operation adds a function to one service', () => {
  const get = toOperation('get', '/cakes')
  const post = toOperation('post', '/cakes')
  const context = toContext([get, post])

  context.insert({ projection: CakesService }).toValue().insert({ projection: CakesFunction, operation: get })
  context.insert({ projection: CakesService }).toValue().insert({ projection: CakesFunction, operation: post })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/cakes_api.blood'))}`,
    `// Code generated by Skmtc. DO NOT EDIT.

namespace cake_shop

pub service CakesApi {
    @http.get("/cakes")
    fn get_cakes() -> ()

    @http.post("/cakes")
    fn post_cakes() -> ()
}
`
  )
})
