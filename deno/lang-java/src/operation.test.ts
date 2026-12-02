/**
 * The operation bases through the real engine (`toArtifacts`): an Index
 * that is a class, and a method for each operation inside it.
 */
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import type { OasOperationProjectionConstructorArgs, Stringable } from '@skmtc/core/dsl'
import type { OasOperationIndexConstructorArgs } from '@skmtc/core'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { JavaChain } from '@/src/JavaChain.ts'
import { JavaClassBody } from '@/src/JavaClassBody.ts'
import { JavaDoc } from '@/src/JavaDoc.ts'
import { JavaMethod, JavaParameter } from '@/src/JavaMethod.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaPathTemplate } from '@/src/JavaPathTemplate.ts'
import { JavaTypeName } from '@/src/JavaTypeName.ts'
import { toJavaOasOperationIndexBase } from '@/src/toJavaOasOperationIndexBase.ts'
import { toJavaOasOperationProjectionBase } from '@/src/toJavaOasOperationProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-java-operations'

const ServiceBase = toJavaOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: () => '@/PetsService.java'
})

class PetsService extends ServiceBase {
  javadoc = new JavaDoc({ text: 'The pets of the store.' })
  value: JavaClassBody

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new JavaClassBody({
      members: ['private final ApiClient client;'],
      methods: this.definitions
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const MethodBase = toJavaOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new JavaName(`${operation.method} pets`).toMemberName(),
  toIdentifierType: () => ({ type: 'method' }),
  toIndex: () => PetsService
})

/** The statement of a method: a request of the operation's path with its method. */
class SendStatement {
  request: JavaChain

  constructor({ method, path, calls }: { method: string; path: string; calls: string[] }) {
    this.request = new JavaChain({
      receiver: `new ApiRequest(${toStringLiteral(method)}, ${new JavaPathTemplate(path)})`,
      calls
    })
  }

  toString(): string {
    return `return client.send(${this.request});`
  }
}

class ServiceMethod extends MethodBase {
  javadoc: JavaDoc
  // The type before the name of the method: Java's definition reads it here.
  returnType: Stringable
  value: JavaMethod

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const { context, operation } = args
    const { placeholders } = new JavaPathTemplate(operation.path)

    this.javadoc = new JavaDoc({ text: `${operation.method} ${operation.path}` })

    this.value = new JavaMethod({
      // A method with no return type is void.
      returnType: operation.method === 'get'
        ? new JavaTypeName({
          context,
          destinationPath: this.settings.exportPath,
          qualifiedName: 'java.util.List'
        })
        : undefined,
      parameters: placeholders.map(name => new JavaParameter({ name, type: 'Long' })),
      statements: [
        new SendStatement({
          method: operation.method,
          path: operation.path,
          calls: placeholders.map(name => `.path(${toStringLiteral(name)}, ${name})`)
        })
      ]
    })

    this.returnType = this.value.returnType
  }

  override toString(): string {
    return `${this.value}`
  }
}

const NestedBase = toJavaOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Nested',
  toIdentifierType: () => ({ type: 'record' }),
  toIndex: () => PetsService
})

class NestedRecord extends NestedBase {
  override toString(): string {
    return '() {}'
  }
}

const document = {
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets': { get: { responses: { '204': { description: 'None' } } } },
    '/pets/{petId}': { delete: { responses: { '204': { description: 'None' } } } }
  }
}

const generate = (projection: typeof ServiceMethod | typeof NestedRecord) => {
  const entry = toOasOperationEntry<EmptyEnrichments>({
    id: ID,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    projections: [projection, PetsService],
    transform({ context, operation, variant }) {
      context.insertOperation({ projection, operation, variant })
    }
  })

  return toArtifacts({
    traceId: 'java-test',
    spanId: 'java-test',
    document: { type: 'oas', value: document as never },
    settings: { basePath: './src/main/java/com/acme', generatedSuffix: '' },
    stackTrail: new StackTrail(['java', 'test']),
    toGeneratorConfigMap: (() => ({ [entry.id]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })
}

Deno.test('each operation adds a method inside one class', () => {
  const { artifacts } = generate(ServiceMethod)

  assertEquals(
    artifacts['src/main/java/com/acme/PetsService.java'],
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme;

import java.util.List;

/**
 * The pets of the store.
 */
public class PetsService {
  private final ApiClient client;

  /**
   * get /pets
   */
  public List getPets() {
    return client.send(new ApiRequest("get", "/pets"));
  }

  /**
   * delete /pets/{petId}
   */
  public void deletePets(Long petId) {
    return client.send(new ApiRequest("delete", "/pets/{petId}")
      .path("petId", petId));
  }
}
`
  )
})

Deno.test('a class Index holds no declaration that is not a method', () => {
  const { artifacts, manifest } = generate(NestedRecord)

  assertEquals(artifacts, {})
  assertStringIncludes(JSON.stringify(manifest), 'this Index does not hold that kind of declaration')
})
