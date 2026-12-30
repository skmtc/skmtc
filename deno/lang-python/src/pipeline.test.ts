import type { PyIdentifierType } from '@/src/PyIdentifier.ts'
/**
 * The language seam through the real engine: a model projection that is a
 * class, one that is a type alias, and an Index class that gets a method
 * for each operation.
 */
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import {
  GenerateContext,
  OasDocument,
  OasInfo,
  OasOperation,
  emptyEnrichmentSchema,
  toModelEntry,
  toOasOperationEntry,
  toSchemaComponentRef
} from '@skmtc/core'
import type {
  EmptyEnrichments,
  GeneratorEntry,
  GeneratorsMapContainer,
  ModelProjectionConstructorArgs,
  OasOperationProjectionConstructorArgs,
  RefName
} from '@skmtc/core'
import { Logger } from '@std/log'
import { assertEquals, assertThrows } from '@std/assert'
import { PyClassValue } from '@/src/PyClassValue.ts'
import { PyFunctionValue } from '@/src/PyFunctionValue.ts'
import { PyParameter } from '@/src/PyParameter.ts'
import { PyParameters } from '@/src/PyParameters.ts'
import { toPyModelProjectionBase } from '@/src/toPyModelProjectionBase.ts'
import { toPyIndexBase } from '@/src/toPyIndexBase.ts'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { IndexConstructorArgs } from '@skmtc/core/toIndexBase'
import { toPyOasOperationProjectionBase } from '@/src/toPyOasOperationProjectionBase.ts'
import { register } from '@/src/register.ts'
import { snakeCase } from '@/src/snakeCase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'
import { nothing, Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'

const ID = '@test/gen-python'
const MODELS_ID = '@test/gen-python-models'

/**
 * The stack of this test: an entry, which transforms nothing, for each
 * generator whose projections the test inserts. The projections of a
 * generator have the type of its entry, so the models have their own.
 */
const toStack = () => {
  const stack: Record<string, GeneratorEntry<unknown>> = {
    [MODELS_ID]: toModelEntry({
      id: MODELS_ID,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    }),
    [ID]: toOasOperationEntry({
      id: ID,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    })
  }

  // One test stack serves every enrichment type the run asks for, so the
  // type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}

const toOperation = (method: 'get' | 'post', path: string) =>
  new OasOperation({ ...fillers.OasOperation, path, method, tags: ['Pets'], responses: {} })

const toContext = (operations: OasOperation[] = []) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations
      })
    },
    // Python reads a dot in a file name as a package, so the suffix is off.
    settings: { generatedSuffix: '' },
    logger: new Logger('test', 'CRITICAL'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStack()
  })

const ModelBase = toPyModelProjectionBase<EmptyEnrichments>({
  id: MODELS_ID,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: (): PyIdentifierType => ({ type: 'class' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/petstore/types/${snakeCase(ref.refName)}.py`)
})

class PetModel extends ModelBase {
  value: PyClassValue

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new PyClassValue({
      bases: ['BaseModel'],
      description: new Present('A pet.'),
      members: ['id: int', 'status: PetStatus']
    })

    this.register({
      imports: {
        pydantic: ['BaseModel'],
        __future__: ['annotations'],
        '@/petstore/types/pet_status.py': ['PetStatus']
      }
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class PetStatusModel extends ModelBase {
  // The base states the usual kind. This class overrides it.
  static override toIdentifierType = (): PyIdentifierType => ({ type: 'type-alias' })

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.register({ imports: { typing: ['Literal'] } })
  }

  override toString(): string {
    return 'Literal["available", "sold"]'
  }
}

Deno.test('a class model renders its header in three groups and its body indented', () => {
  const context = toContext()

  context.insert({ projection: PetModel, ref: toSchemaComponentRef('Pet' as RefName) })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/petstore/types/pet.py'))}`,
    'from __future__ import annotations\n\n' +
      'from pydantic import BaseModel\n\n' +
      'from .pet_status import PetStatus\n\n\n' +
      'class Pet(BaseModel):\n' +
      '    """A pet."""\n' +
      '    id: int\n' +
      '    status: PetStatus\n'
  )
})

Deno.test('a type alias renders as a type statement', () => {
  const context = toContext()

  context.insert({ projection: PetStatusModel, ref: toSchemaComponentRef('PetStatus' as RefName) })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/petstore/types/pet_status.py'))}`,
    'from typing import Literal\n\n\ntype PetStatus = Literal["available", "sold"]\n'
  )
})

Deno.test('a deferred import renders below the definitions, with the names of its plain twin', () => {
  // The trap: the engine registers a plain import for the same module. The
  // two must merge into one statement, below the class, or the cycle
  // between the two modules stays.
  const context = toContext()

  context.insert({ projection: PetModel, ref: toSchemaComponentRef('Pet' as RefName) })

  register(context, {
    deferredImports: { '@/petstore/types/pet_status.py': ['PetStatus'] },
    destinationPath: normalizeWorkspacePath('@/petstore/types/pet.py')
  })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/petstore/types/pet.py'))}`,
    'from __future__ import annotations\n\n' +
      'from pydantic import BaseModel\n\n\n' +
      'class Pet(BaseModel):\n' +
      '    """A pet."""\n' +
      '    id: int\n' +
      '    status: PetStatus\n\n\n' +
      'from .pet_status import PetStatus  # noqa: E402\n'
  )
})

const ResourceBase = toPyIndexBase<GeneratedValue>({
  id: ID,
  toIdentifierName: () => 'Pets',
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/petstore/resources/pets.py')
})

class PetsResource extends ResourceBase {
  value: PyClassValue

  constructor(args: IndexConstructorArgs) {
    super(args)

    this.value = new PyClassValue({
      bases: ['SyncAPIResource'],
      description: nothing,
      members: this.definitions,
      separator: '\n\n'
    })

    this.register({ imports: { '@/petstore/_resource.py': ['SyncAPIResource'] } })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const MethodBase = toPyOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => `${operation.method}_pets`,
  toIdentifierType: () => ({ type: 'def' }),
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
    return `return self._client.request(${toStringLiteral(this.method)}, ${toStringLiteral(this.path)})`
  }
}

class ResourceMethod extends MethodBase {
  decorators = ['override']
  value: PyFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new PyFunctionValue({
      parameters: new PyParameters({
        positional: [new PyParameter({ name: 'self', type: nothing, defaultValue: nothing })]
      }),
      returnType: 'object',
      description: new Present(`${this.operation.method} ${this.operation.path}`),
      statements: [new RequestStatement(this.operation)]
    })
  }

  override toString(): string {
    return `${this.value}`
  }
}

Deno.test('each operation adds an indented method to one class', () => {
  const getPets = toOperation('get', '/pets')
  const postPets = toOperation('post', '/pets')
  const context = toContext([getPets, postPets])

  context.insert({ projection: PetsResource }).toValue().insert({ projection: ResourceMethod, operation: getPets })
  context.insert({ projection: PetsResource }).toValue().insert({ projection: ResourceMethod, operation: postPets })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/petstore/resources/pets.py'))}`,
    'from .._resource import SyncAPIResource\n\n\n' +
      'class Pets(SyncAPIResource):\n' +
      '    @override\n' +
      '    def get_pets(self) -> object:\n' +
      '        """get /pets"""\n' +
      '        return self._client.request("get", "/pets")\n\n' +
      '    @override\n' +
      '    def post_pets(self) -> object:\n' +
      '        """post /pets"""\n' +
      '        return self._client.request("post", "/pets")\n'
  )
})

Deno.test('an export path in another spelling merges with its plain twin', () => {
  // The trap: the engine registers `@/…`. A deferred import spelled `./…`
  // must move that statement, not add a second one.
  const context = toContext()

  context.insert({ projection: PetModel, ref: toSchemaComponentRef('Pet' as RefName) })

  register(context, {
    deferredImports: { './petstore/types/pet_status.py': ['PetStatus'] },
    destinationPath: normalizeWorkspacePath('@/petstore/types/pet.py')
  })

  const file = `${context.getFile(normalizeWorkspacePath('@/petstore/types/pet.py'))}`

  assertEquals(file.match(/import PetStatus/g)?.length, 1)
  assertEquals(file.endsWith('from .pet_status import PetStatus  # noqa: E402\n'), true)
})

Deno.test('a file whose name Python cannot import stops the run', () => {
  // The default generated suffix. No other file imports this one, so only
  // the file itself can report it.
  assertThrows(
    () =>
      register(toContext(), {
        imports: { typing: ['Literal'] },
        destinationPath: normalizeWorkspacePath('@/petstore/types/pet.generated.py')
      }),
    Error,
    'settings.generatedSuffix'
  )
})

Deno.test('an import of a project file with no names stops the run', () => {
  const context = toContext()

  register(context, {
    imports: { '@/petstore/_client.py': [] },
    destinationPath: normalizeWorkspacePath('@/petstore/resources/pets.py')
  })

  assertThrows(() => `${context.getFile(normalizeWorkspacePath('@/petstore/resources/pets.py'))}`, Error, 'has no names')
})

Deno.test('a name that a file binds twice stops the run', () => {
  // The trap: Python accepts both imports and keeps the last one.
  const context = toContext()

  register(context, {
    imports: { pydantic: ['Field'], '@/petstore/types/field.py': ['Field'] },
    destinationPath: normalizeWorkspacePath('@/petstore/types/form.py')
  })

  assertThrows(
    () => `${context.getFile(normalizeWorkspacePath('@/petstore/types/form.py'))}`,
    Error,
    "binds the name 'Field' twice"
  )
})
