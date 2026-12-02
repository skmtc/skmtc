/**
 * The language seam through the real engine (`toArtifacts`): a model
 * projection that is a struct with a comment, one that is a type alias
 * with an import, and the definition that a snippet registers.
 */
import { assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/dsl'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { createEnum } from '@/src/createIdentifier.ts'
import { findInlineType } from '@/src/findInlineType.ts'
import { SwiftEnumCase } from '@/src/SwiftEnumCase.ts'
import { swift } from '@/src/SwiftLang.ts'
import { SwiftProperty } from '@/src/SwiftProperty.ts'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { SwiftTypeBody } from '@/src/SwiftTypeBody.ts'
import { toSwiftModelProjectionBase } from '@/src/toSwiftModelProjectionBase.ts'

const ID = '@test/gen-swift'

const ModelBase = toSwiftModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: ({ refName }) => ({ type: refName === 'Timestamp' ? 'typealias' : 'struct' }),
  toExportPath: ({ ref }) => `@/Models/${ref.refName}.swift`
})

/** The kind of a pet: a snippet that declares an enum in a file of its own. */
class PetKind extends SwiftSnippet {
  value: SwiftTypeBody

  constructor({ context, owner }: { context: ModelProjectionConstructorArgs['context']; owner: string }) {
    super({ context, stackTrail: new StackTrail(['components', 'schemas', owner, 'properties', 'kind']) })

    this.value = new SwiftTypeBody({
      inherits: ['String', 'Codable'],
      members: [new SwiftEnumCase({ name: 'cat', rawValue: '"cat"' })]
    })

    findInlineType(context, {
      name: 'PetKind',
      stackTrail: this.stackTrail,
      destinationPath: '@/Models/PetKind.swift'
    }) ??
      this.defineAndRegister({
        identifier: createEnum('PetKind'),
        value: this,
        destinationPath: '@/Models/PetKind.swift'
      })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class Model extends ModelBase {
  description: string | undefined
  value: SwiftTypeBody | 'Date'

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const schema = args.context.resolveSchemaRefOnce(args.ref)

    this.description = 'description' in schema ? schema.description : undefined

    this.value =
      args.ref.refName === 'Timestamp'
        ? 'Date'
        : new SwiftTypeBody({
            inherits: ['Codable'],
            members: [
              new SwiftProperty({ name: 'bornAt', type: 'Timestamp' }),
              new SwiftProperty({ name: 'kind', type: 'PetKind' })
            ]
          })

    // A file of the same module: Swift reads its names with no import.
    this.register({ imports: args.ref.refName === 'Timestamp' ? ['Foundation'] : ['@/Models/Timestamp.swift'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Model],
  transform({ context, ref }) {
    context.insertModel(Model, ref)

    new PetKind({ context, owner: 'Pet' })
  }
})

/** An entry whose two models each declare `PetKind` for a schema of their own. */
const clashEntry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform({ context, ref }) {
    new PetKind({ context, owner: ref.refName })
  }
})

const document = {
  openapi: '3.0.3',
  info: { title: 'Swift fixture', version: '0.0.1' },
  paths: {},
  components: {
    schemas: {
      Pet: { type: 'object', description: 'A pet.\nIt has an owner.' },
      Timestamp: { type: 'string', format: 'date-time' }
    }
  }
}

const generate = (stackEntry: typeof entry = entry) =>
  toArtifacts({
    traceId: 'swift-test',
    spanId: 'swift-test',
    // The fixture is a plain literal: the OpenAPI document type is only
    // claimed here, in test code.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './Sources/PetStore', generatedSuffix: '' },
    stackTrail: new StackTrail(['swift', 'test']),
    // One test stack serves every enrichment type the run asks for, so
    // the type is a claim here.
    toGeneratorConfigMap: (() => ({ [ID]: stackEntry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('the run writes one file for each model and one for the snippet definition', () => {
  const { artifacts, manifest } = generate()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(Object.keys(artifacts).toSorted(), [
    'Sources/PetStore/Models/Pet.swift',
    'Sources/PetStore/Models/PetKind.swift',
    'Sources/PetStore/Models/Timestamp.swift'
  ])
})

Deno.test('a struct model renders its comment, and no import of a file of its module', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['Sources/PetStore/Models/Pet.swift'],
    `// Generated by Skmtc. Do not edit.

/// A pet.
/// It has an owner.
public struct Pet: Codable {
    public var bornAt: Timestamp

    public var kind: PetKind
}
`
  )
})

Deno.test('a type alias renders with its import', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['Sources/PetStore/Models/Timestamp.swift'],
    `// Generated by Skmtc. Do not edit.

import Foundation

public typealias Timestamp = Date
`
  )
})

Deno.test('a snippet declares a type once, for each walk of its schema', () => {
  const { artifacts } = generate()

  // The trap: the transform runs for two models, and each builds the snippet.
  assertEquals(
    artifacts['Sources/PetStore/Models/PetKind.swift'],
    `// Generated by Skmtc. Do not edit.

public enum PetKind: String, Codable {
    case cat = "cat"
}
`
  )
})

Deno.test('a type name that two schemas give stops the run, and names both schemas', () => {
  const { artifacts, manifest } = generate(clashEntry)

  assertEquals(Object.keys(artifacts), [])
  assertStringIncludes(
    JSON.stringify(manifest.parseIssues),
    "has two schemas for the type 'PetKind': the schema at '#/components/schemas/Pet/properties/kind', and the inline schema at '#/components/schemas/Timestamp/properties/kind'"
  )
})

Deno.test('a description argument comes before the description of the value', () => {
  const identifier = swift.toIdentifier({ name: 'Pet', type: 'typealias' })
  // A definition reads one field of the context when it is made.
  const context = { capturesRender: false } as never

  assertEquals(
    `${swift.toDefinition({ context, identifier, value: 'String', description: 'A pet.' })}`,
    '/// A pet.\npublic typealias Pet = String'
  )
  assertEquals(
    `${swift.toDefinition({ context, identifier, value: { description: 'From the value.', toString: () => 'Int' } })}`,
    '/// From the value.\npublic typealias Pet = Int'
  )
})

Deno.test('the lang refuses an identifier of another language', () => {
  assertThrows(
    () =>
      swift.toDefinition({
        context: undefined as never,
        identifier: { name: 'Pet', exported: true, declarationKey: () => 'Pet' },
        value: 'String'
      }),
    Error,
    'got a foreign identifier'
  )
})
