/**
 * The operation bases through the real engine, from a document to files:
 * an Index struct that gets a function for each operation, an operation
 * with a file of its own, and the `mod.rs` that declares both files.
 */
// Core has no path of its own for `OasOperationIndexConstructorArgs`.
import type { OasOperationIndexConstructorArgs } from '@skmtc/core'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/dsl'
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { RsChain } from '@/src/RsChain.ts'
import { RsFunctionValue } from '@/src/RsFunction.ts'
import { RsImpl } from '@/src/RsImpl.ts'
import { RsName } from '@/src/RsName.ts'
import { RsField, RsStruct } from '@/src/RsStruct.ts'
import { toRsOasOperationIndexBase } from '@/src/toRsOasOperationIndexBase.ts'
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

const ServiceBase = toRsOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'PetsApi',
  toIdentifierType: () => ({ type: 'struct' }),
  toExportPath: () => '@/pets_api.rs'
})

class PetsApi extends ServiceBase {
  description = 'The pets of the store.'
  struct: RsStruct
  methods: RsImpl

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.struct = new RsStruct([new RsField({ name: 'client', type: 'Client', exported: false })])

    // The functions arrive after this constructor.
    this.methods = new RsImpl({ name: 'PetsApi', items: this.definitions })
  }

  override toString(): string {
    return `${this.struct}

${this.methods}`
  }
}

/** The body of a function: a call of the client with the operation's method and path. */
class RequestChain {
  chain: RsChain

  constructor({ method, path }: { method: string; path: string }) {
    this.chain = new RsChain({
      receiver: 'self.client',
      links: [`.request(${toStringLiteral(method)}, ${toStringLiteral(path)})`, '.await']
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
  toIndex: () => PetsApi
})

class ServiceMethod extends MethodBase {
  description: string
  value: RsFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.description = `${this.operation.method} ${this.operation.path}`

    this.value = new RsFunctionValue({
      parameters: ['&self'],
      result: 'Response',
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
  toExportPath: ({ operation }) => `@/${operation.method}_pets_route.rs`
})

/** An operation with a file of its own. */
class RouteFunction extends FunctionBase {
  value: RsFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new RsFunctionValue({
      parameters: [],
      result: "&'static str",
      statements: [toStringLiteral(this.operation.path)]
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

/** A declaration that an `impl` block cannot hold. */
const NestedBase = toRsOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Nested',
  toIdentifierType: () => ({ type: 'struct' }),
  toIndex: () => PetsApi
})

class NestedStruct extends NestedBase {
  override toString(): string {
    return '{}'
  }
}

const generate = (projections: (typeof ServiceMethod | typeof RouteFunction | typeof NestedStruct)[]) =>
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
          for (const projection of projections) {
            context.insertOperation({ projection, operation, variant })
          }
        }
      })
    })) as Parameters<typeof toArtifacts>[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })

Deno.test('each operation adds a function to the impl block of one struct', () => {
  const { artifacts, manifest } = generate([ServiceMethod])

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['src/pets_api.rs'],
    `// @generated by Skmtc. Do not edit.

/// The pets of the store.
pub struct PetsApi {
    client: Client,
}

impl PetsApi {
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

Deno.test('an Index declares its file once, and a member declares nothing', () => {
  const { artifacts } = generate([ServiceMethod])

  assertEquals(
    artifacts['src/mod.rs'],
    `// @generated by Skmtc. Do not edit.

pub mod pets_api;

pub use pets_api::PetsApi;
`
  )
})

Deno.test('an operation with a file of its own declares the file and makes its name public', () => {
  const { artifacts } = generate([RouteFunction])

  assertEquals(
    artifacts['src/get_pets_route.rs'],
    `// @generated by Skmtc. Do not edit.

pub fn get_pets_route() -> &'static str {
    "/pets"
}
`
  )

  assertEquals(
    artifacts['src/mod.rs'],
    `// @generated by Skmtc. Do not edit.

pub mod get_pets_route;
pub mod post_pets_route;

pub use get_pets_route::get_pets_route;
pub use post_pets_route::post_pets_route;
`
  )
})

Deno.test('an Index holds no declaration that is not a function', () => {
  const { manifest } = generate([NestedStruct])

  assertStringIncludes(
    JSON.stringify(manifest.parseIssues),
    'this Index does not hold that kind of declaration'
  )
})
