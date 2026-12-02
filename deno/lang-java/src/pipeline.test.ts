/**
 * The language seam through the real engine (`toArtifacts`): a model
 * projection that is a record with a doc comment and annotations, one
 * that is an enum in another package, and an inline record that a walk
 * finds again.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toSchemaComponentRef } from '@skmtc/core/refFns'
import type { RefName } from '@skmtc/core/RefName'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/dsl'
import { assertEquals, assertThrows } from '@std/assert'
import { JavaAnnotation, JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaDoc, JavaDocParam } from '@/src/JavaDoc.ts'
import { JavaEnum, JavaEnumConstant } from '@/src/JavaEnum.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaComponent, JavaRecord } from '@/src/JavaRecord.ts'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { JavaTypeName } from '@/src/JavaTypeName.ts'
import { createRecord } from '@/src/createIdentifier.ts'
import { findInlineType } from '@/src/findInlineType.ts'
import { defineAndRegister } from '@/src/register.ts'
import { toJavaModelProjectionBase } from '@/src/toJavaModelProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-java'

const ModelBase = toJavaModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new JavaName(ref.refName).toTypeName(),
  toIdentifierType: ({ refName }) => ({ type: refName === 'pet_status' ? 'enum' : 'record' }),
  toExportPath: ({ ref }) =>
    `@/${ref.refName === 'pet_status' ? 'enums' : 'models'}/${new JavaName(ref.refName).toTypeName()}.java`
})

class StatusModel extends ModelBase {
  value: JavaEnum

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new JavaEnum({
      constants: ['available', 'sold'].map(
        value =>
          new JavaEnumConstant({
            name: new JavaName(value).toConstantName(),
            arguments: toStringLiteral(value)
          })
      )
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class PetModel extends ModelBase {
  javadoc: JavaDoc
  annotations: JavaAnnotations
  value: JavaRecord

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const destinationPath = this.settings.exportPath

    const status = this.insertModel(StatusModel, toSchemaComponentRef('pet_status' as RefName))
    const list = new JavaTypeName({ context: this.context, destinationPath, qualifiedName: 'java.util.List' })

    this.javadoc = new JavaDoc({
      text: 'A pet.',
      params: [new JavaDocParam({ name: 'id', text: 'The id of the pet.' })]
    })

    this.annotations = JavaAnnotations.toLines([
      new JavaAnnotation({ name: 'Deprecated' })
    ])

    this.value = new JavaRecord({
      components: [
        new JavaComponent({ name: 'id', type: 'Long' }),
        new JavaComponent({ name: 'status', type: status.toName() }),
        new JavaComponent({ name: 'tags', type: `${list}<String>` })
      ]
    })
  }

  override toString(): string {
    return `${this.value}`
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

Deno.test('a run writes each public type into a file of its name', () => {
  const { artifacts, manifest } = generate()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/main/java/com/acme/enums/PetStatus.java',
    'src/main/java/com/acme/models/Pet.java'
  ])
})

Deno.test('a record renders its doc comment, its annotations and its imports', () => {
  const { artifacts } = generate()

  // The enum is in another package, so the engine's import of it renders.
  assertEquals(
    artifacts['src/main/java/com/acme/models/Pet.java'],
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme.models;

import com.acme.enums.PetStatus;
import java.util.List;

/**
 * A pet.
 *
 * @param id The id of the pet.
 */
@Deprecated
public record Pet(
  Long id,
  PetStatus status,
  List<String> tags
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
  AVAILABLE("available"),
  SOLD("sold");
}
`
  )
})

class InlineRecord extends JavaSnippet {
  value = new JavaRecord({ components: ['String line1'] })

  override toString(): string {
    return `${this.value}`
  }
}

class InlineModel extends ModelBase {
  name = 'PetHome'

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const destinationPath = '@/models/PetHome.java'
    const home = new StackTrail(['components', 'schemas', 'pet', 'properties', 'home'])
    const other = new StackTrail(['components', 'schemas', 'pet', 'properties', 'Home'])

    const toRecord = (stackTrail: StackTrail) =>
      findInlineType(this.context, { name: this.name, stackTrail, destinationPath }) ??
        defineAndRegister(this.context, {
          identifier: createRecord(this.name),
          value: new InlineRecord({ context: this.context, stackTrail: stackTrail.clone() }),
          destinationPath
        })

    // A second walk of one schema finds the record of the first.
    assertEquals(toRecord(home), toRecord(home))

    // Another schema that gives the same name stops the run.
    assertThrows(() => toRecord(other), Error, `has two schemas for the type 'PetHome'`)
  }

  override toString(): string {
    return `(${this.name} home) {}`
  }
}

Deno.test('an inline record is declared once, and a second schema of its name stops the run', () => {
  const inlineEntry = toModelEntry<EmptyEnrichments>({
    id: ID,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    projections: [InlineModel],
    transform({ context, ref }) {
      if (ref.refName === 'pet') {
        context.insertModel(InlineModel, ref)
      }
    }
  })

  const { artifacts, manifest } = toArtifacts({
    traceId: 'java-test',
    spanId: 'java-test',
    document: { type: 'oas', value: document as never },
    settings: { basePath: './src/main/java/com/acme', generatedSuffix: '' },
    stackTrail: new StackTrail(['java', 'test']),
    toGeneratorConfigMap: (() => ({ [inlineEntry.id]: inlineEntry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['src/main/java/com/acme/models/PetHome.java'],
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme.models;

public record PetHome(
  String line1
) {}
`
  )
})
