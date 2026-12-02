/**
 * The language seam through the real engine (`toArtifacts`): a model that
 * is a record with a comment, one that is an enum with an attribute, one
 * that is an alias, and one that is a class in another namespace.
 */
import { assertEquals } from '@std/assert'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/dsl'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { toSchemaComponentRef } from '@skmtc/core/refFns'
import type { RefName } from '@skmtc/core/RefName'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { CsAliasTarget } from '@/src/CsAliasTarget.ts'
import { CsAttribute, CsAttributes } from '@/src/CsAttribute.ts'
import { CsEnum, CsEnumMember } from '@/src/CsEnum.ts'
import { CsGeneric } from '@/src/CsGeneric.ts'
import { CsHeritage } from '@/src/CsHeritage.ts'
import type { CsIdentifierType } from '@/src/CsIdentifier.ts'
import { CsProperty } from '@/src/CsProperty.ts'
import { CsQualifiedName } from '@/src/CsQualifiedName.ts'
import { CsRecord } from '@/src/CsRecord.ts'
import { toCsModelProjectionBase } from '@/src/toCsModelProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-csharp'

/** The kind and the folder of each model of the fixture. */
const MODELS: Record<string, { kind: CsIdentifierType; folder: string }> = {
  Pet: { kind: { type: 'record' }, folder: '' },
  PetStatus: { kind: { type: 'enum' }, folder: '' },
  PetId: { kind: { type: 'alias' }, folder: '' },
  Tags: { kind: { type: 'class' }, folder: 'Shared/' }
}

const ModelBase = toCsModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: ({ refName }) => MODELS[refName].kind,
  toExportPath: ({ ref }) => `@/${MODELS[ref.refName].folder}${ref.refName}.cs`
})

type ModelArgs = ModelProjectionConstructorArgs<EmptyEnrichments>

class PetStatusModel extends ModelBase {
  description = 'The state of a pet.'
  attributes: CsAttributes
  value: CsEnum

  constructor(args: ModelArgs) {
    super(args)

    this.attributes = new CsAttributes([
      new CsAttribute({
        name: 'JsonConverter',
        arguments: ['typeof(JsonStringEnumConverter<PetStatus>)']
      })
    ])

    this.value = new CsEnum([
      new CsEnumMember({ name: 'Available' }),
      new CsEnumMember({ name: 'Sold' })
    ])

    this.register({ imports: ['System.Text.Json.Serialization'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class PetIdModel extends ModelBase {
  value = new CsAliasTarget(new CsQualifiedName({ namespace: 'System', name: 'Guid' }))

  override toString(): string {
    return `${this.value}`
  }
}

class TagsModel extends ModelBase {
  value: CsHeritage

  constructor(args: ModelArgs) {
    super(args)

    this.value = new CsHeritage([new CsGeneric({ name: 'List', arguments: ['string'] })])

    // A namespace that is undefined is no import.
    this.register({ imports: ['System.Collections.Generic', undefined] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

// A component of the fixture's name: the brand of a ref name is a claim here.
const toRef = (refName: string) => toSchemaComponentRef(refName as RefName)

class PetModel extends ModelBase {
  description = 'A pet.'
  value: CsRecord

  constructor(args: ModelArgs) {
    super(args)

    // The engine registers the import of each model's file.
    const [id, status, tags] = [
      this.insertModel(PetIdModel, toRef('PetId')),
      this.insertModel(PetStatusModel, toRef('PetStatus')),
      this.insertModel(TagsModel, toRef('Tags'))
    ].map(inserted => inserted.toName())

    this.value = new CsRecord([
      new CsProperty({
        name: 'Id',
        type: id,
        required: true,
        description: 'The id of the pet.',
        attributes: [
          new CsAttribute({ name: 'JsonPropertyName', arguments: [toStringLiteral('id')] })
        ]
      }),
      new CsProperty({ name: 'Status', type: `${status}?`, required: false }),
      new CsProperty({ name: 'Tags', type: tags, required: true })
    ])

    this.register({ imports: ['System.Text.Json.Serialization'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const PROJECTIONS = [PetModel, PetStatusModel, PetIdModel, TagsModel]

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: PROJECTIONS,
  // The fixture has one component, so the transform runs once.
  transform({ context }) {
    context.insertModel(PetModel, toRef('Pet'))
  }
})

const generate = () =>
  toArtifacts({
    traceId: 'csharp-test',
    spanId: 'csharp-test',
    document: {
      type: 'oas',
      value: {
        openapi: '3.0.3',
        info: { title: 'Pets', version: '1.0.0' },
        paths: {},
        components: { schemas: { Pet: { type: 'object' } } }
      }
    },
    settings: { basePath: './src/pet-store', generatedSuffix: '' },
    stackTrail: new StackTrail(['csharp', 'test']),
    // One test stack serves every enrichment type the run asks for, so
    // the type is a claim here.
    toGeneratorConfigMap: (() => ({ [ID]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('the run writes one file for each model, below the base path', () => {
  const { artifacts, manifest } = generate()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)
  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/pet-store/Pet.cs',
    'src/pet-store/PetId.cs',
    'src/pet-store/PetStatus.cs',
    'src/pet-store/Shared/Tags.cs'
  ])
})

Deno.test('a record renders its comment, and a using for another namespace only', () => {
  const { artifacts } = generate()

  // PetId.cs and PetStatus.cs are in the namespace of Pet.cs, and have no using.
  assertEquals(
    artifacts['src/pet-store/Pet.cs'],
    `// <auto-generated/>
#nullable enable

using System.Text.Json.Serialization;
using PetStore.Shared;

namespace PetStore;

/// <summary>
/// A pet.
/// </summary>
public sealed partial record Pet
{
    /// <summary>
    /// The id of the pet.
    /// </summary>
    [JsonPropertyName("id")]
    public required PetId Id { get; init; }

    public PetStatus? Status { get; init; }

    public required Tags Tags { get; init; }
}
`
  )
})

Deno.test('an enum renders its comment and its attributes above the head', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['src/pet-store/PetStatus.cs'],
    `// <auto-generated/>
#nullable enable

using System.Text.Json.Serialization;

namespace PetStore;

/// <summary>
/// The state of a pet.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PetStatus>))]
public enum PetStatus
{
    Available,

    Sold
}
`
  )
})

Deno.test('an alias renders with no namespace', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['src/pet-store/PetId.cs'],
    `// <auto-generated/>
#nullable enable

global using PetId = System.Guid;
`
  )
})

Deno.test('a class in a folder is in the namespace of the folder', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['src/pet-store/Shared/Tags.cs'],
    `// <auto-generated/>
#nullable enable

using System.Collections.Generic;

namespace PetStore.Shared;

public sealed partial class Tags : List<string>;
`
  )
})
