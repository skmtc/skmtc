/**
 * The language seam through the real engine (`toArtifacts`): a model
 * projection that is a class with a doc comment, one that is an enum in
 * another namespace, and the `use` lines that the file writes for them.
 */
import { assertEquals } from '@std/assert'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { toRefParts } from '@skmtc/core/refFns'
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import type { ClientSettings } from '@skmtc/core/Settings'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { PhpClassValue } from '@/src/PhpClassValue.ts'
import { PhpDocTag } from '@/src/PhpDocBlock.ts'
import { PhpFunctionValue } from '@/src/PhpFunctionValue.ts'
import { PhpMethodSet } from '@/src/PhpMethodSet.ts'
import { PhpEnumCase, PhpEnumValue } from '@/src/PhpEnumValue.ts'
import { PhpConstructor, PhpParameter } from '@/src/PhpMethod.ts'
import { PhpName } from '@/src/PhpName.ts'
import { toPhpModelProjectionBase } from '@/src/toPhpModelProjectionBase.ts'
import { toPhpIndexBase } from '@/src/toPhpIndexBase.ts'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { IndexConstructorArgs } from '@skmtc/core/toIndexBase'
import { toPhpOasOperationProjectionBase } from '@/src/toPhpOasOperationProjectionBase.ts'
import { PhpString } from '@/src/PhpString.ts'

const ID = '@test/gen-php'

const document = {
  openapi: '3.0.3',
  info: { title: 'Test', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      pet: { type: 'object', properties: { id: { type: 'string' } } },
      pet_status: { type: 'string', enum: ['available', 'sold'] },
    },
  },
}

// A base for each kind of definition: its kind and its folder are fixed.
const EnumBase = toPhpModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new PhpName(ref.refName).toClassName(),
  toIdentifierType: () => ({ type: 'enum' }),
  toExportPath({ ref, enrichments, variant, toWorkspacePath }) {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return toWorkspacePath(`@/Enum/${name}.php`)
  },
})

const ModelBase = toPhpModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new PhpName(ref.refName).toClassName(),
  toIdentifierType: () => ({ type: 'class', typeName: 'final readonly' }),
  toExportPath({ ref, enrichments, variant, toWorkspacePath }) {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return toWorkspacePath(`@/Model/${name}.php`)
  },
})

class StatusModel extends EnumBase {
  value: PhpEnumValue

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new PhpEnumValue({
      backing: 'string',
      cases: ['available', 'sold'].map(
        (value) =>
          new PhpEnumCase({
            name: new PhpName(value).toCaseName(),
            value: new PhpString(value),
            description: nothing,
          }),
      ),
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class PetModel extends ModelBase {
  description = new Present('A pet.')
  value: PhpClassValue

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    // The engine registers the import of the enum, which is in another file.
    const status = this.insert({ projection: StatusModel, ref: toRefParts({ $ref: '#/components/schemas/pet_status' }) })

    this.value = new PhpClassValue({
      interfaces: ['JsonSerializable'],
      members: [
        new PhpConstructor({
          parameters: [
            new PhpParameter({
              name: 'id',
              type: 'string',
              modifiers: ['public'],
              defaultValue: nothing,
              description: nothing,
            }),
            new PhpParameter({
              name: 'status',
              type: status.toName(),
              modifiers: ['public'],
              defaultValue: nothing,
              description: nothing,
            }),
          ],
        }),
      ],
    })

    this.register({ imports: ['JsonSerializable'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [PetModel, StatusModel],
  isSupported: ({ ref }) => ref.refName === 'pet' || ref.refName === 'pet_status',
  transform({ context, ref }) {
    if (ref.refName === 'pet') {
      context.insert({ projection: PetModel, ref })
      return
    }

    context.insert({ projection: StatusModel, ref })
  },
})

const generate = (settings: ClientSettings) =>
  toArtifacts({
    traceId: 'lang-php-test',
    spanId: 'lang-php-test',
    // The document is a plain literal; its type is asserted here, in test code.
    document: { type: 'oas', value: document as never },
    settings,
    stackTrail: new StackTrail(['lang-php', 'test']),
    // The cast bridges the caller-chosen EnrichmentType generic. Test only.
    toGeneratorConfigMap: (() => ({ [ID]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true,
  })

Deno.test('a class renders its doc comment, its namespace and a use line for each other namespace', () => {
  const { artifacts, manifest } = generate({
    basePath: './src',
    generatedSuffix: '',
    packages: [{ rootPath: 'Model', moduleName: 'Acme\\Shop\\Model' }],
  })

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)
  assertEquals(Object.keys(artifacts).toSorted(), ['src/Enum/PetStatus.php', 'src/Model/Pet.php'])

  assertEquals(
    artifacts['src/Model/Pet.php'],
    `<?php

// Code generated by Skmtc. DO NOT EDIT.

declare(strict_types=1);

namespace Acme\\Shop\\Model;

use Enum\\PetStatus;
use JsonSerializable;

/**
 * A pet.
 */
final readonly class Pet implements JsonSerializable
{
    public function __construct(
        public string $id,
        public PetStatus $status,
    ) {
    }
}
`,
  )
})

Deno.test('an enum renders its cases in a file of its namespace', () => {
  const { artifacts } = generate({ basePath: './src', generatedSuffix: '' })

  assertEquals(
    artifacts['src/Enum/PetStatus.php'],
    `<?php

// Code generated by Skmtc. DO NOT EDIT.

declare(strict_types=1);

namespace Enum;

enum PetStatus: string
{
    case Available = 'available';
    case Sold = 'sold';
}
`,
  )
})

Deno.test('the engine adds its suffix to the name of each file by default', () => {
  const { artifacts } = generate({ basePath: './src' })

  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/Enum/PetStatus.generated.php',
    'src/Model/Pet.generated.php',
  ])
})

const operationDocument = {
  openapi: '3.0.3',
  info: { title: 'Test', version: '1.0.0' },
  paths: {
    '/pets': {
      get: { responses: { '204': { description: 'none' } } },
      post: { responses: { '204': { description: 'none' } } },
    },
  },
}

const ServiceBase = toPhpIndexBase<GeneratedValue>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'class', typeName: 'final readonly' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/Api/PetsService.php'),
})

class PetsService extends ServiceBase {
  description = new Present('The pets of the store.')
  value: PhpClassValue

  constructor(args: IndexConstructorArgs) {
    super(args)

    this.value = new PhpClassValue({
      members: [
        new PhpMethodSet({
          members: [
            new PhpConstructor({
              parameters: [
                new PhpParameter({
                  name: 'transport',
                  type: 'Transport',
                  modifiers: ['private'],
                  defaultValue: nothing,
                  description: nothing,
                }),
              ],
            }),
          ],
          methods: this.definitions,
        }),
      ],
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const MethodBase = toPhpOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new PhpName(`${operation.method} pets`).toVariableName(),
  toIdentifierType: () => ({ type: 'method', typeName: 'public' }),
})

/** The method body: a request of the operation's path with its method. */
class RequestStatement {
  method: string
  path: string

  constructor({ method, path }: { method: string; path: string }) {
    this.method = method
    this.path = path
  }

  toString(): string {
    return `$this->transport->request(${new PhpString(this.method)}, ${new PhpString(this.path)});`
  }
}

class ServiceMethod extends MethodBase {
  description: Maybe<string>
  tags: PhpDocTag[]
  value: PhpFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.description = new Present(`${this.operation.method} ${this.operation.path}`)
    this.tags = [new PhpDocTag({ name: 'throws', value: 'ApiException' })]

    this.value = new PhpFunctionValue({
      parameters: [],
      returnType: 'void',
      statements: [new RequestStatement(this.operation)],
    })

    this.register({ imports: [{ name: 'Transport', path: '@/Http/Transport.php' }] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const generateOperations = (projection: typeof ServiceMethod) =>
  toArtifacts({
    traceId: 'lang-php-test',
    spanId: 'lang-php-test',
    document: { type: 'oas', value: operationDocument as never },
    settings: { basePath: './src', generatedSuffix: '' },
    stackTrail: new StackTrail(['lang-php', 'test']),
    toGeneratorConfigMap: (() => ({
      [ID]: toOasOperationEntry<EmptyEnrichments>({
        id: ID,
        toEnrichmentSchema: () => emptyEnrichmentSchema,
        projections: [projection],
        transform({ context, operation, variant }) {
          context.insert({ projection: PetsService }).toValue().insert({ projection, operation, variant })
        },
      }),
    })) as Parameters<typeof toArtifacts>[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true,
  })

Deno.test('each operation adds a method to the body of one class', () => {
  const { artifacts } = generateOperations(ServiceMethod)

  assertEquals(
    artifacts['src/Api/PetsService.php'],
    `<?php

// Code generated by Skmtc. DO NOT EDIT.

declare(strict_types=1);

namespace Api;

use Http\\Transport;

/**
 * The pets of the store.
 */
final readonly class PetsService
{
    public function __construct(
        private Transport $transport,
    ) {
    }

    /**
     * get /pets
     *
     * @throws ApiException
     */
    public function getPets(): void
    {
        $this->transport->request('get', '/pets');
    }

    /**
     * post /pets
     *
     * @throws ApiException
     */
    public function postPets(): void
    {
        $this->transport->request('post', '/pets');
    }
}
`,
  )
})

