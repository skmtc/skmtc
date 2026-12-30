import type { ToModelExportPathArgs } from '@skmtc/core/modelTypes'
import type { ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'
/**
 * The language seam through the real engine (`toArtifacts`): a model
 * generator of this test, with a projection that is a case class with a
 * comment, one that is an enum, and one that is a type alias.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { StackTrail } from '@skmtc/core/StackTrail'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { OpenAPIV3 } from 'openapi-types'
import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { ScalaCaseClass } from '@/src/ScalaCaseClass.ts'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import { ScalaParameter } from '@/src/ScalaParameter.ts'
import { ScalaEnum, ScalaEnumCase } from '@/src/ScalaEnum.ts'
import { scala } from '@/src/ScalaLang.ts'
import { createType } from '@/src/createIdentifier.ts'
import { toScalaModelProjectionBase } from '@/src/toScalaModelProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-scala'

const ModelBase = toScalaModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: (): ScalaIdentifierType => ({ type: 'caseClass' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/${ref.refName}.scala`),
})

type Args = ModelProjectionConstructorArgs<EmptyEnrichments>

class PetModel extends ModelBase {
  doc = new ScalaDoc({ description: new Present('A pet.') })
  value: ScalaCaseClass

  constructor(args: Args) {
    super(args)

    this.value = new ScalaCaseClass([
      new ScalaParameter({ name: 'id', type: 'UUID', defaultValue: nothing }),
      new ScalaParameter({ name: 'status', type: 'PetStatus', defaultValue: nothing }),
      new ScalaParameter({ name: 'price', type: 'Money', defaultValue: nothing }),
    ])

    this.register({
      imports: {
        'java.util': ['UUID'],
        // A file of the same folder: Scala reads its names with no import.
        '@/PetStatus.scala': ['PetStatus'],
        // A file of another folder is in another package.
        '@/shared/Money.scala': ['Money'],
      },
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class PetStatusModel extends ModelBase {
  // The base states the usual kind. This class overrides it.
  static override toIdentifierType = (): ScalaIdentifierType => ({ type: 'enum' })

  value: ScalaEnum

  constructor(args: Args) {
    super(args)

    this.value = new ScalaEnum({
      parameters: ['val value: String'],
      cases: [
        new ScalaEnumCase({
          name: 'Sold',
          parent: this.settings.identifier.name,
          arguments: [toStringLiteral('sold')],
        }),
      ],
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class MoneyModel extends ModelBase {
  // The base states the usual kind and folder. This class overrides both.
  static override toIdentifierType = (): ScalaIdentifierType => ({ type: 'type' })

  static override toExportPath = ({ ref, toWorkspacePath }: ToModelExportPathArgs<EmptyEnrichments>) =>
    toWorkspacePath(`@/shared/${ref.refName}.scala`)

  override toString(): string {
    return 'BigDecimal'
  }
}

const MODELS = new Map<string, typeof PetModel | typeof PetStatusModel | typeof MoneyModel>([
  ['Pet', PetModel],
  ['PetStatus', PetStatusModel],
  ['Money', MoneyModel],
])

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: Array.from(MODELS.values()),
  transform({ context, ref }) {
    const model = MODELS.get(ref.refName)

    if (model !== undefined) {
      context.insert({ projection: model, ref })
    }
  },
})

const document: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Pipeline', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      Pet: { type: 'object' },
      PetStatus: { type: 'string', enum: ['sold'] },
      Money: { type: 'number' },
    },
  },
}

const generate = () =>
  toArtifacts({
    traceId: 'lang-scala-test',
    spanId: 'lang-scala-test',
    document: { type: 'oas', value: document },
    settings: { basePath: './src/main/scala/petstore', generatedSuffix: '' },
    stackTrail: new StackTrail(['lang-scala', 'test']),
    // The config map takes the enrichment type that its caller chooses, so
    // the type of one entry is a claim here.
    toGeneratorConfigMap: (() => ({ [ID]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: 0,
    silent: true,
  })

Deno.test('a run writes one Scala file for each model, with no error', () => {
  const { artifacts, manifest } = generate()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/main/scala/petstore/Pet.scala',
    'src/main/scala/petstore/PetStatus.scala',
    'src/main/scala/petstore/shared/Money.scala',
  ])
})

Deno.test('a case class renders its package, its imports and its comment', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['src/main/scala/petstore/Pet.scala'],
    `// Generated by Skmtc. Do not edit.

package petstore

import java.util.UUID
import petstore.shared.Money

/** A pet. */
final case class Pet(
  id: UUID,
  status: PetStatus,
  price: Money
)
`,
  )
})

Deno.test('an enum and a type alias render the head of their kind', () => {
  const { artifacts } = generate()

  assertStringIncludes(
    artifacts['src/main/scala/petstore/PetStatus.scala'],
    `enum PetStatus(val value: String):
  case Sold extends PetStatus("sold")
`,
  )
  assertEquals(
    artifacts['src/main/scala/petstore/shared/Money.scala'],
    `// Generated by Skmtc. Do not edit.

package petstore.shared

type Money = BigDecimal
`,
  )
})

Deno.test('the engine and a generator make the same identifier', () => {
  assertEquals(`${scala.toIdentifier({ name: 'Tags', type: 'type' })}`, `${createType('Tags')}`)
})

Deno.test('a name is one definition in a folder', () => {
  assertEquals(scala.toNameScope?.({ path: '@/models/Pet.scala' }), '@/models')
})
