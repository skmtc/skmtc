/**
 * The Java layer in the real pipeline: a small model generator that is
 * written here runs through `toArtifacts`. It covers a file for each
 * type, the package and the imports of a file, and a reference to a type
 * in another package.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toSchemaComponentRef } from '@skmtc/core/refFns'
import type { RefName } from '@skmtc/core/RefName'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import { JavaAnnotation } from '@/src/JavaAnnotation.ts'
import { JavaDoc } from '@/src/JavaDoc.ts'
import { JavaEnum, JavaEnumConstant } from '@/src/JavaEnum.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaComponent, JavaRecord } from '@/src/JavaRecord.ts'
import { JavaStringLiteral } from '@/src/JavaStringLiteral.ts'
import { JavaTypeName } from '@/src/JavaTypeName.ts'
import { toJavaModelProjectionBase } from '@/src/toJavaModelProjectionBase.ts'

const ID = '@test/gen-java-models'

const StatusBase = toJavaModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new JavaName(ref.refName).toTypeName(),
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath({ ref, enrichments, variant, toWorkspacePath }) {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return toWorkspacePath(`@/enums/${name}.java`)
  }
})

/** An enum, in a package of its own. */
class StatusModel extends StatusBase {
  declaration: JavaEnum

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.declaration = new JavaEnum({
      name: args.settings.identifier.name,
      javadoc: nothing,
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
  toExportPath({ ref, enrichments, variant, toWorkspacePath }) {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return toWorkspacePath(`@/models/${name}.java`)
  }
})

/** A record that reads a type of a library and a model of another package. */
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

    const status = this.insert({ projection: StatusModel, ref: toSchemaComponentRef('pet_status' as RefName) })

    this.declaration = new JavaRecord({
      name: settings.identifier.name,
      javadoc: new Present(new JavaDoc({ text: new Present('A pet.'), returns: nothing })),
      components: [
        new JavaComponent({
          name: 'id',
          type: new JavaTypeName({ context, destinationPath, qualifiedName: 'java.lang.Long' }),
          annotations: [new JavaAnnotation({ name: jsonProperty, arguments: new Present(new JavaStringLiteral('id')) })]
        }),
        new JavaComponent({
          name: 'tags',
          type: new JavaTypeName({ context, destinationPath, qualifiedName: 'java.util.List' })
        }),
        new JavaComponent({ name: 'status', type: status.toName() })
      ]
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
      context.insert({ projection: PetModel, ref })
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

const generate = () =>
  toArtifacts({
    traceId: 'java-test',
    spanId: 'java-test',
    // The fixture is a plain literal: the OpenAPI document type is only asserted here.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './src/main/java/com/acme', generatedSuffix: '' },
    stackTrail: new StackTrail(['java', 'test']),
    // The cast bridges the config map's caller-chosen EnrichmentType generic.
    toGeneratorConfigMap: (() => ({ [entry.id]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('a run writes each type into a file of its name', () => {
  const { artifacts, manifest } = generate()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/main/java/com/acme/enums/PetStatus.java',
    'src/main/java/com/acme/models/Pet.java'
  ])
})

Deno.test('a record renders its declaration and its imports', () => {
  const { artifacts } = generate()

  // A type of another package has an import, and a type of `java.lang`
  // has none.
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
  PetStatus status
) {}
`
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
