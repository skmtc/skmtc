/**
 * The Java layer in the real pipeline: a small model generator that is
 * written here runs through `toArtifacts`. It covers a file for each
 * type, the package and the imports of a file, a reference to a type in
 * another package, and a nested type.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toSchemaComponentRef } from '@skmtc/core/refFns'
import type { RefName } from '@skmtc/core/RefName'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { JavaAnnotation } from '@/src/JavaAnnotation.ts'
import { JavaDoc } from '@/src/JavaDoc.ts'
import { JavaEnum, JavaEnumConstant } from '@/src/JavaEnum.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaNestedType } from '@/src/JavaNestedType.ts'
import { JavaComponent, JavaRecord } from '@/src/JavaRecord.ts'
import { JavaStringLiteral } from '@/src/JavaStringLiteral.ts'
import { JavaTypeName } from '@/src/JavaTypeName.ts'
import { claimNestedName, toNestedTypes } from '@/src/register.ts'
import { toJavaModelProjectionBase } from '@/src/toJavaModelProjectionBase.ts'

const ID = '@test/gen-java-models'

const StatusBase = toJavaModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new JavaName(ref.refName).toTypeName(),
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath({ ref, enrichments, variant }) {
    return `@/enums/${this.toIdentifierName({ ref, enrichments, variant })}.java`
  }
})

/** An enum, in a package of its own. */
class StatusModel extends StatusBase {
  declaration: JavaEnum

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.declaration = new JavaEnum({
      name: args.settings.identifier.name,
      constants: [new JavaEnumConstant({ name: 'AVAILABLE' }), new JavaEnumConstant({ name: 'SOLD' })]
    })
  }

  override toString(): string {
    return `${this.declaration}`
  }
}

const PetBase = toJavaModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new JavaName(ref.refName).toTypeName(),
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath({ ref, enrichments, variant }) {
    return `@/models/${this.toIdentifierName({ ref, enrichments, variant })}.java`
  }
})

/** A record that reads a type of a library, a model of another package, and two nested types. */
class PetModel extends PetBase {
  declaration: JavaRecord

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const { context, settings } = args
    const destinationPath = settings.exportPath

    const jsonProperty = new JavaTypeName({
      context,
      destinationPath,
      qualifiedName: 'com.fasterxml.jackson.annotation.JsonProperty'
    })

    const status = this.insertModel(StatusModel, toSchemaComponentRef('pet_status' as RefName))

    const toOwner = () =>
      new JavaNestedType({
        context,
        destinationPath,
        declaration: new JavaRecord({
          name: claimNestedName(context, { destinationPath, name: 'Owner', hidden: new Set(['Size']) }),
          components: ['String name']
        })
      })

    this.declaration = new JavaRecord({
      name: settings.identifier.name,
      javadoc: new JavaDoc({ text: 'A pet.' }),
      components: [
        new JavaComponent({
          name: 'id',
          type: new JavaTypeName({ context, destinationPath, qualifiedName: 'java.lang.Long' }),
          annotations: [new JavaAnnotation({ name: jsonProperty, arguments: new JavaStringLiteral('id') })]
        }),
        new JavaComponent({
          name: 'tags',
          type: new JavaTypeName({ context, destinationPath, qualifiedName: 'java.util.List' })
        }),
        new JavaComponent({ name: 'status', type: status.toName() }),
        new JavaComponent({ name: 'owner', type: toOwner() }),
        // A second nested type that asks for the same name gets a number.
        new JavaComponent({ name: 'keeper', type: toOwner() }),
        new JavaComponent({
          name: 'size',
          type: new JavaNestedType({
            context,
            destinationPath,
            declaration: new JavaEnum({
              // `Size` is a name that the file cannot hide, and `Pet` is the type of the file.
              name: claimNestedName(context, { destinationPath, name: 'Size', hidden: new Set(['Size']) }),
              constants: [claimNestedName(context, { destinationPath, name: 'Pet' }), 'LARGE']
            })
          })
        })
      ],
      members: [toNestedTypes(context, destinationPath)]
    })
  }

  override toString(): string {
    return `${this.declaration}`
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [PetModel, StatusModel],
  transform({ context, ref }) {
    if (ref.refName === 'pet') {
      context.insertModel(PetModel, ref)
    }
  }
})

const document = {
  openapi: '3.0.3',
  info: { title: 'Java fixture', version: '0.0.1' },
  paths: {},
  components: {
    schemas: {
      pet: { type: 'object', properties: { id: { type: 'integer' } } },
      pet_status: { type: 'string', enum: ['available', 'sold'] }
    }
  }
}

/** A record that declares two nested types of one name. */
class ClashModel extends PetBase {
  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const { context, settings } = args
    const destinationPath = settings.exportPath

    new JavaNestedType({
      context,
      destinationPath,
      declaration: new JavaRecord({ name: 'Owner', components: ['String name'] })
    })

    new JavaNestedType({
      context,
      destinationPath,
      declaration: new JavaEnum({ name: 'Owner', constants: ['SMALL'] })
    })
  }
}

const clashEntry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [ClashModel],
  transform({ context, ref }) {
    if (ref.refName === 'pet') {
      context.insertModel(ClashModel, ref)
    }
  }
})

const generate = (generator: typeof entry = entry) =>
  toArtifacts({
    traceId: 'java-test',
    spanId: 'java-test',
    // The fixture is a plain literal: the OpenAPI document type is only asserted here.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './src/main/java/com/acme', generatedSuffix: '' },
    stackTrail: new StackTrail(['java', 'test']),
    // The cast bridges the config map's caller-chosen EnrichmentType generic.
    toGeneratorConfigMap: (() => ({ [generator.id]: generator })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('a run writes each type into a file of its name, and no file for a nested type', () => {
  const { artifacts, manifest } = generate()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/main/java/com/acme/enums/PetStatus.java',
    'src/main/java/com/acme/models/Pet.java'
  ])
})

Deno.test('a record renders its declaration, its imports and its nested types', () => {
  const { artifacts } = generate()

  // A type of another package has an import, and a type of `java.lang`
  // has none. Each nested type is in the body once, in the order it was
  // made.
  assertEquals(
    artifacts['src/main/java/com/acme/models/Pet.java'],
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme.models;

import com.acme.enums.PetStatus;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * A pet.
 */
public record Pet(
  @JsonProperty("id") Long id,
  List tags,
  PetStatus status,
  Owner owner,
  Owner2 keeper,
  Size2 size
) {
  public record Owner(
    String name
  ) {}

  public record Owner2(
    String name
  ) {}

  public enum Size2 {
    Pet2,
    LARGE
  }
}
`
  )
})

Deno.test('two nested types of one name in a file stop the model, and name the file', () => {
  const { artifacts, manifest } = generate(clashEntry)

  assertEquals(Object.keys(artifacts), [])

  assertStringIncludes(
    JSON.stringify(manifest),
    "Cannot declare the nested type 'Owner' in '@/models/Pet.java'"
  )
})

Deno.test('an enum renders in the package of its folder', () => {
  const { artifacts } = generate()

  assertEquals(
    artifacts['src/main/java/com/acme/enums/PetStatus.java'],
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme.enums;

public enum PetStatus {
  AVAILABLE,
  SOLD
}
`
  )
})
