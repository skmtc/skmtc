/**
 * The Java layer for operations in the real pipeline: a class that is an
 * Index gets one method for each operation.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { JavaClass } from '@/src/JavaClass.ts'
import { JavaDoc } from '@/src/JavaDoc.ts'
import { JavaField } from '@/src/JavaField.ts'
import { JavaMethod, JavaParameter } from '@/src/JavaMethod.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaPathTemplate } from '@/src/JavaPathTemplate.ts'
import { JavaRecord } from '@/src/JavaRecord.ts'
import { JavaReturn } from '@/src/JavaStatement.ts'
import { JavaTypeName } from '@/src/JavaTypeName.ts'
import { toJavaOasOperationIndexBase } from '@/src/toJavaOasOperationIndexBase.ts'
import { toJavaOasOperationProjectionBase } from '@/src/toJavaOasOperationProjectionBase.ts'

const ID = '@test/gen-java-operations'

const ServiceBase = toJavaOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath: () => '@/PetsService.java'
})

class PetsService extends ServiceBase {
  declaration: JavaClass

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.declaration = new JavaClass({
      name: this.settings.identifier.name,
      javadoc: new JavaDoc({ text: 'The pets of the store.' }),
      // The class reads `definitions` when it renders: the methods arrive later.
      members: [new JavaField({ name: 'client', type: 'ApiClient' }), this.definitions]
    })
  }

  override toString(): string {
    return `${this.declaration}`
  }
}

const MethodBase = toJavaOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new JavaName(operation.method, 'pets').toMemberName(),
  toIdentifierType: () => ({ type: 'method' }),
  toIndex: () => PetsService
})

class ServiceMethod extends MethodBase {
  method: JavaMethod

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const { context, operation } = args
    const template = new JavaPathTemplate(operation.path)

    this.method = new JavaMethod({
      name: this.settings.identifier.name,
      javadoc: new JavaDoc({ text: operation.summary }),
      // The type is registered into the file of the Index.
      returnType: new JavaTypeName({
        context,
        destinationPath: this.settings.exportPath,
        qualifiedName: 'java.util.List'
      }),
      parameters: template.placeholders.map(name => new JavaParameter({ name, type: 'Long' })),
      statements: [new JavaReturn(template)]
    })
  }

  override toString(): string {
    return `${this.method}`
  }
}

const NestedBase = toJavaOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Nested',
  toIdentifierType: () => ({ type: 'type' }),
  toIndex: () => PetsService
})

class NestedRecord extends NestedBase {
  declaration = new JavaRecord({ name: 'Nested', components: [] })

  override toString(): string {
    return `${this.declaration}`
  }
}

const document = {
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets': { get: { summary: 'List the pets.', responses: { '204': { description: 'None' } } } },
    '/pets/{petId}': { delete: { responses: { '204': { description: 'None' } } } }
  }
}

const methodEntry = toOasOperationEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [ServiceMethod],
  transform({ context, operation, variant }) {
    context.insertOperation({ projection: ServiceMethod, operation, variant })
  }
})

const nestedEntry = toOasOperationEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [NestedRecord],
  transform({ context, operation, variant }) {
    context.insertOperation({ projection: NestedRecord, operation, variant })
  }
})

const generate = (entry: typeof methodEntry) => {

  return toArtifacts({
    traceId: 'java-test',
    spanId: 'java-test',
    // The fixture is a plain literal: the OpenAPI document type is only asserted here.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './api', generatedSuffix: '' },
    stackTrail: new StackTrail(['java', 'test']),
    // The cast bridges the config map's caller-chosen EnrichmentType generic.
    toGeneratorConfigMap: (() => ({ [entry.id]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })
}

Deno.test('each operation adds a method inside one class', () => {
  const { artifacts, manifest } = generate(methodEntry)

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['api/PetsService.java'],
    `// Code generated by Skmtc. DO NOT EDIT.

package api;

import java.util.List;

/**
 * The pets of the store.
 */
public final class PetsService {
  private final ApiClient client;

  /**
   * List the pets.
   */
  public List getPets() {
    return "/pets";
  }

  public List deletePets(Long petId) {
    return "/pets/{petId}";
  }
}
`
  )
})

Deno.test('a class Index holds no declaration that is not a method', () => {
  const { artifacts, manifest } = generate(nestedEntry)

  assertEquals(artifacts, {})
  assertStringIncludes(JSON.stringify(manifest), 'this Index does not hold that kind of declaration')
})
