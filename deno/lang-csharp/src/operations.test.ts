/**
 * The operation bases through the real engine (`toArtifacts`): a class
 * Index that gets one method for each operation, and the kinds of
 * declaration that it refuses.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
// No own-path export in core: OasOperationIndexConstructorArgs.
import type { OasOperationIndexConstructorArgs } from '@skmtc/core'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/dsl'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { CsCallChain } from '@/src/CsCallChain.ts'
import { CsClassValue } from '@/src/CsClassValue.ts'
import { CsGeneric } from '@/src/CsGeneric.ts'
import { CsMethodValue } from '@/src/CsMethodValue.ts'
import { CsName } from '@/src/CsName.ts'
import { CsParameter } from '@/src/CsParameter.ts'
import { toCsOasOperationIndexBase } from '@/src/toCsOasOperationIndexBase.ts'
import { toCsOasOperationProjectionBase } from '@/src/toCsOasOperationProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-csharp-operations'

const ServiceBase = toCsOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: () => '@/PetsService.cs'
})

class PetsService extends ServiceBase {
  description = 'The pets of the store.'
  value: CsClassValue

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new CsClassValue({
      parameters: [new CsParameter({ name: 'client', type: 'ApiClient' })],
      members: this.definitions
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const MethodBase = toCsOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => `${new CsName(`${operation.method} pets`).toPascal()}Async`,
  toIdentifierType: () => ({ type: 'method' }),
  toIndex: () => PetsService
})

/** The statement of the body: the request of the operation's path with its method. */
class SendStatement {
  request: CsCallChain

  constructor({ method, path }: { method: string; path: string }) {
    this.request = new CsCallChain({
      target: 'client',
      calls: [`.SendAsync(${toStringLiteral(method)}, ${toStringLiteral(path)}, cancellationToken)`]
    })
  }

  toString(): string {
    return `return ${this.request};`
  }
}

class ServiceMethod extends MethodBase {
  description: string
  returnType: CsGeneric
  value: CsMethodValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.description = `${this.operation.method} ${this.operation.path}`
    this.returnType = new CsGeneric({ name: 'Task', arguments: ['string'] })

    this.value = new CsMethodValue({
      parameters: [
        new CsParameter({
          name: 'cancellationToken',
          type: 'CancellationToken',
          defaultValue: 'default'
        })
      ],
      statements: [new SendStatement(this.operation)]
    })

    this.register({ imports: ['System.Threading', 'System.Threading.Tasks'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const NestedBase = toCsOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Nested',
  toIdentifierType: () => ({ type: 'record' }),
  toIndex: () => PetsService
})

class NestedRecord extends NestedBase {
  override toString(): string {
    return ';'
  }
}

/** Two operations of one path. */
const document = {
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1.0.0' },
  paths: {
    '/pets': {
      get: { responses: { '204': { description: 'none' } } },
      post: { responses: { '204': { description: 'none' } } }
    }
  }
}

const generate = (projection: typeof ServiceMethod | typeof NestedRecord) =>
  toArtifacts({
    traceId: 'csharp-test',
    spanId: 'csharp-test',
    // The document is a plain literal: its type is a claim here.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './src/pet-store', generatedSuffix: '' },
    stackTrail: new StackTrail(['csharp', 'test']),
    // One test stack serves every enrichment type the run asks for, so
    // the type is a claim here.
    toGeneratorConfigMap: (() => ({
      [ID]: toOasOperationEntry<EmptyEnrichments>({
        id: ID,
        toEnrichmentSchema: () => emptyEnrichmentSchema,
        projections: [projection],
        transform({ context, operation, variant }) {
          context.insertOperation({ projection, operation, variant })
        }
      })
    })) as Parameters<typeof toArtifacts>[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('each operation adds a method inside one class', () => {
  const { artifacts, manifest } = generate(ServiceMethod)

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['src/pet-store/PetsService.cs'],
    `// <auto-generated/>
#nullable enable

using System.Threading;
using System.Threading.Tasks;

namespace PetStore;

/// <summary>
/// The pets of the store.
/// </summary>
public sealed partial class PetsService(ApiClient client)
{
    /// <summary>
    /// get /pets
    /// </summary>
    public Task<string> GetPetsAsync(CancellationToken cancellationToken = default)
    {
        return client
            .SendAsync("get", "/pets", cancellationToken);
    }

    /// <summary>
    /// post /pets
    /// </summary>
    public Task<string> PostPetsAsync(CancellationToken cancellationToken = default)
    {
        return client
            .SendAsync("post", "/pets", cancellationToken);
    }
}
`
  )
})

Deno.test('a class Index holds no declaration that is not a method', () => {
  const { artifacts, manifest } = generate(NestedRecord)

  assertEquals(artifacts, {})
  assertStringIncludes(
    JSON.stringify(manifest.parseIssues),
    'this Index does not hold that kind of declaration'
  )
})
