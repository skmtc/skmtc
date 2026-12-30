/**
 * The operation bases through the real engine, from a document to files:
 * an Index block that gets a function for each operation, an operation
 * with a file of its own, and the `mod.rs` that declares both files.
 */
import { type Maybe, Present } from '@skmtc/core/Nothing'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { RsAwait, RsChain } from '@/src/RsChain.ts'
import { RsFunctionValue, RsReceiver } from '@/src/RsFunction.ts'
import { RsBlock } from '@/src/RsBlock.ts'
import { RsName } from '@/src/RsName.ts'
import { toRsIndexBase } from '@/src/toRsIndexBase.ts'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { IndexConstructorArgs } from '@skmtc/core/toIndexBase'
import { toRsOasOperationProjectionBase } from '@/src/toRsOasOperationProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-rust-operations'

const ok = { '200': { description: 'ok' } }

const document = {
  openapi: '3.0.3',
  info: { title: 'Test', version: '1.0.0' },
  paths: {
    '/pets': {
      get: { responses: ok },
      post: { responses: ok }
    }
  }
}

const ClientMethodsBase = toRsIndexBase<GeneratedValue>({
  id: ID,
  toIdentifierName: () => 'ClientMethods',
  toIdentifierType: () => ({ type: 'impl', typeName: 'client::Client' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/operations.rs')
})

class ClientMethods extends ClientMethodsBase {
  methods: RsBlock

  constructor(args: IndexConstructorArgs) {
    super(args)

    // The functions arrive after this constructor.
    this.methods = new RsBlock(this.definitions, { separator: '\n\n' })

    this.register({ imports: { '@/mod.rs': ['client'] } })
  }

  override toString(): string {
    return `${this.methods}`
  }
}

/** The body of a function: a call of the client with the operation's method and path. */
class RequestChain {
  chain: RsChain

  constructor({ method, path }: { method: string; path: string }) {
    this.chain = new RsChain({
      receiver: 'self.client',
      links: [`.request(${toStringLiteral(method)}, ${toStringLiteral(path)})`, new RsAwait()]
    })
  }

  toString(): string {
    return `${this.chain}`
  }
}

const MethodBase = toRsOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new RsName(`${operation.method} pets`).toSnake(),
  toIdentifierType: () => ({ type: 'asyncFn' }),
})

class ServiceMethod extends MethodBase {
  description: Maybe<string>
  value: RsFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.description = new Present(`${this.operation.method} ${this.operation.path}`)

    this.value = new RsFunctionValue({
      parameters: [new RsReceiver()],
      result: new Present('Response'),
      statements: [new RequestChain(this.operation)]
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const FunctionBase = toRsOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new RsName(`${operation.method} pets route`).toSnake(),
  toIdentifierType: () => ({ type: 'fn' }),
  toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`@/${operation.method}_pets_route.rs`)
})

/** An operation with a file of its own. */
class RouteFunction extends FunctionBase {
  value: RsFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new RsFunctionValue({
      parameters: [],
      result: new Present("&'static str"),
      statements: [toStringLiteral(this.operation.path)]
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const generate = (projections: (typeof ServiceMethod | typeof RouteFunction)[]) =>
  toArtifacts({
    traceId: 'lang-rust-test',
    spanId: 'lang-rust-test',
    // The document is a plain literal: its OpenAPI type is a claim of this test.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './src', generatedSuffix: '' },
    stackTrail: new StackTrail(['lang-rust', 'test']),
    // One test stack serves every enrichment type the run asks for.
    toGeneratorConfigMap: (() => ({
      [ID]: toOasOperationEntry<EmptyEnrichments>({
        id: ID,
        toEnrichmentSchema: () => emptyEnrichmentSchema,
        projections,
        transform({ context, operation, variant }) {
          // A projection with a file of its own is also held by the Index.
          for (const projection of projections) {
            context.insert({ projection: ClientMethods }).toValue().insert({ projection, operation, variant })
          }
        }
      })
    })) as Parameters<typeof toArtifacts>[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('each operation adds a function to the impl block of the Index', () => {
  const { artifacts, manifest } = generate([ServiceMethod])

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['src/operations.rs'],
    `// @generated by Skmtc. Do not edit.

use super::client;

impl client::Client {
    /// get /pets
    pub async fn get_pets(&self) -> Response {
        self.client
            .request("get", "/pets")
            .await
    }

    /// post /pets
    pub async fn post_pets(&self) -> Response {
        self.client
            .request("post", "/pets")
            .await
    }
}
`
  )
})

Deno.test('an operation with a file of its own is in that file, with a public name', () => {
  const { artifacts } = generate([RouteFunction])

  assertEquals(
    artifacts['src/get_pets_route.rs'],
    `// @generated by Skmtc. Do not edit.

pub fn get_pets_route() -> &'static str {
    "/pets"
}
`
  )
})
