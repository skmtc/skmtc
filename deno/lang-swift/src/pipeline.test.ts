import { nothing, Present } from '@skmtc/core/Nothing'
import type { SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'
/**
 * The language seam through the real engine (`toArtifacts`): a model
 * projection that is a struct with a comment, one that is a type alias
 * with an import, and the definition that a snippet registers.
 */
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { assertEquals, assertThrows } from '@std/assert'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { createEnum } from '@/src/createIdentifier.ts'
import { SwiftAttributes, SwiftDeprecated } from '@/src/SwiftAttributes.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'
import { SwiftEnumCase } from '@/src/SwiftEnumCase.ts'
import { SwiftName } from '@/src/SwiftName.ts'
import { SwiftFileTypes } from '@/src/SwiftTypeScope.ts'
import { swift } from '@/src/SwiftLang.ts'
import { SwiftProperty } from '@/src/SwiftProperty.ts'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { SwiftTypeBody } from '@/src/SwiftTypeBody.ts'
import { toSwiftModelProjectionBase } from '@/src/toSwiftModelProjectionBase.ts'

const ID = '@test/gen-swift'

const ModelBase = toSwiftModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: (): SwiftIdentifierType => ({ type: 'struct' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/Models/${ref.refName}.swift`)
})

/** The kind of a pet: a snippet that declares an enum in a file of its own. */
class PetKind extends SwiftSnippet {
  value: SwiftTypeBody

  constructor({ context, owner }: { context: ModelProjectionConstructorArgs['context']; owner: string }) {
    super({ context, stackTrail: new StackTrail(['components', 'schemas', owner, 'properties', 'kind']) })

    this.value = new SwiftTypeBody({
      inherits: ['String', 'Codable'],
      members: [new SwiftEnumCase({ name: 'cat', rawValue: new Present('"cat"'), payload: nothing })]
    })

    new SwiftFileTypes({
      context,
      destinationPath: normalizeWorkspacePath('@/Models/PetKind.swift'),
      toTypeName: text => new SwiftName(text).toType(),
      parts: ['Pet']
    })
      .toChild('kind')
      .declare({ createIdentifier: createEnum, value: this })
  }

  override toString(): string {
    return `${this.value}`
  }
}

/** An object schema: a struct. */
class StructModel extends ModelBase {
  comment: SwiftComment
  value: SwiftTypeBody

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const schema = args.context.resolveSchemaRefOnce(args.ref)

    this.comment = new SwiftComment('description' in schema ? schema.description : nothing)

    this.value = new SwiftTypeBody({
      inherits: ['Codable'],
      members: [
        new SwiftProperty({ name: 'bornAt', type: 'Timestamp', description: nothing }),
        new SwiftProperty({ name: 'kind', type: 'PetKind', description: nothing })
      ]
    })

    // A file of the same module: Swift reads its names with no import.
    this.register({ imports: ['@/Models/Timestamp.swift'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

/** A string schema: a type alias. */
class AliasModel extends ModelBase {
  // The base states the usual kind. This class overrides it.
  static override toIdentifierType = (): SwiftIdentifierType => ({ type: 'typealias' })

  comment: SwiftComment
  value = 'Date'

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const schema = args.context.resolveSchemaRefOnce(args.ref)

    this.comment = new SwiftComment('description' in schema ? schema.description : nothing)

    this.register({ imports: ['Foundation'] })
  }

  override toString(): string {
    return this.value
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [StructModel, AliasModel],
  transform({ context, ref }) {
    const schema = context.resolveSchemaRefOnce(ref)

    if (schema.type === 'object') {
      context.insert({ projection: StructModel, ref })
    } else {
      context.insert({ projection: AliasModel, ref })
    }

    new PetKind({ context, owner: 'Pet' })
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

Deno.test('a description argument comes before the comment of the value', () => {
  const identifier = swift.toIdentifier({ name: 'Pet', type: 'typealias' })
  // A definition reads one field of the context when it is made.
  const context = { capturesRender: false } as never

  assertEquals(
    `${swift.toDefinition({ context, identifier, value: 'String', description: new Present('A pet.') })}`,
    '/// A pet.\npublic typealias Pet = String'
  )
  assertEquals(
    `${swift.toDefinition({ context, identifier, value: { comment: new SwiftComment(new Present('From the value.')), toString: () => 'Int' }, description: nothing })}`,
    '/// From the value.\npublic typealias Pet = Int'
  )
})

Deno.test('a definition writes the attributes of its value between the comment and the head', () => {
  const identifier = swift.toIdentifier({ name: 'listPets', type: 'func' })
  // A definition reads one field of the context when it is made.
  const context = { capturesRender: false } as never

  const value = {
    comment: new SwiftComment(new Present('List the pets.')),
    attributes: new SwiftAttributes([new SwiftDeprecated(nothing), nothing]),
    toString: () => '() {}'
  }

  assertEquals(
    `${swift.toDefinition({ context, identifier, value, description: nothing })}`,
    '/// List the pets.\n@available(*, deprecated)\npublic func listPets() {}'
  )
  assertEquals(`${new SwiftAttributes([nothing])}`, '')
  assertEquals(
    `${new SwiftDeprecated(new Present('Do not use "old".'))}`,
    '@available(*, deprecated, message: "Do not use \\"old\\".")'
  )
})

Deno.test('the lang refuses an identifier of another language', () => {
  assertThrows(
    () =>
      swift.toDefinition({
        context: undefined as never,
        identifier: { name: 'Pet', typeName: nothing, exported: true, declarationKey: () => 'Pet' },
        value: 'String',
        description: nothing
      }),
    Error,
    'got a foreign identifier'
  )
})
