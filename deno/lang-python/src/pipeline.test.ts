/**
 * The language seam through the real engine: a model projection that is a
 * class, one that is a type alias, and an Index class that gets a method
 * for each operation.
 */
import {
  GenerateContext,
  OasDocument,
  OasInfo,
  OasOperation,
  emptyEnrichmentSchema,
  toModelEntry,
  toOasOperationEntry,
  StackTrail,
  toSchemaComponentRef
} from '@skmtc/core'
import type {
  EmptyEnrichments,
  GeneratorEntry,
  GeneratorsMapContainer,
  ModelProjectionConstructorArgs,
  OasOperationIndexConstructorArgs,
  OasOperationProjectionConstructorArgs,
  RefName
} from '@skmtc/core'
import { Logger } from '@std/log'
import { assertEquals, assertStrictEquals, assertThrows } from '@std/assert'
import { PyClassValue } from '@/src/PyClassValue.ts'
import { PyFunctionValue } from '@/src/PyFunctionValue.ts'
import { PyParameter } from '@/src/PyParameter.ts'
import { PyParameters } from '@/src/PyParameters.ts'
import { toPyModelProjectionBase } from '@/src/toPyModelProjectionBase.ts'
import { toPyOasOperationIndexBase } from '@/src/toPyOasOperationIndexBase.ts'
import { toPyOasOperationProjectionBase } from '@/src/toPyOasOperationProjectionBase.ts'
import { defineAndRegister, register } from '@/src/register.ts'
import { createClass } from '@/src/createIdentifier.ts'
import { findInlineClass } from '@/src/findInlineClass.ts'
import { PySnippet } from '@/src/PySnippet.ts'
import { snakeCase } from '@/src/snakeCase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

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
  new OasOperation({ ...OasOperation.leftOut, path, method, pathItem: undefined, tags: ['Pets'], responses: {} })

const toContext = (operations: OasOperation[] = []) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...OasInfo.leftOut, title: 'Test', version: '1.0.0' }),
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
  toIdentifierType: ({ refName }) => ({ type: refName === 'PetStatus' ? 'type-alias' : 'class' }),
  toExportPath: ({ ref }) => `@/petstore/types/${snakeCase(ref.refName)}.py`
})

class PetModel extends ModelBase {
  value: PyClassValue

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new PyClassValue({
      bases: ['BaseModel'],
      description: 'A pet.',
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

  context.insertModel(PetModel, toSchemaComponentRef('Pet' as RefName))

  assertEquals(
    `${context.getFile('@/petstore/types/pet.py')}`,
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

  context.insertModel(PetStatusModel, toSchemaComponentRef('PetStatus' as RefName))

  assertEquals(
    `${context.getFile('@/petstore/types/pet_status.py')}`,
    'from typing import Literal\n\n\ntype PetStatus = Literal["available", "sold"]\n'
  )
})

Deno.test('a deferred import renders below the definitions, with the names of its plain twin', () => {
  // The trap: the engine registers a plain import for the same module. The
  // two must merge into one statement, below the class, or the cycle
  // between the two modules stays.
  const context = toContext()

  context.insertModel(PetModel, toSchemaComponentRef('Pet' as RefName))

  register(context, {
    deferredImports: { '@/petstore/types/pet_status.py': ['PetStatus'] },
    destinationPath: '@/petstore/types/pet.py'
  })

  assertEquals(
    `${context.getFile('@/petstore/types/pet.py')}`,
    'from __future__ import annotations\n\n' +
      'from pydantic import BaseModel\n\n\n' +
      'class Pet(BaseModel):\n' +
      '    """A pet."""\n' +
      '    id: int\n' +
      '    status: PetStatus\n\n\n' +
      'from .pet_status import PetStatus  # noqa: E402\n'
  )
})

const ResourceBase = toPyOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Pets',
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: () => '@/petstore/resources/pets.py'
})

class PetsResource extends ResourceBase {
  value: PyClassValue

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new PyClassValue({
      bases: ['SyncAPIResource'],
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
  toIndex: () => PetsResource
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
      parameters: new PyParameters({ positional: [new PyParameter({ name: 'self' })] }),
      returnType: 'object',
      description: `${this.operation.method} ${this.operation.path}`,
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

  context.insertOperation({ projection: ResourceMethod, operation: getPets })
  context.insertOperation({ projection: ResourceMethod, operation: postPets })

  assertEquals(
    `${context.getFile('@/petstore/resources/pets.py')}`,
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

Deno.test('a class Index holds no declaration that is not a member', () => {
  const getPets = toOperation('get', '/pets')
  const context = toContext([getPets])

  const NestedClassBase = toPyOasOperationProjectionBase<EmptyEnrichments>({
    id: ID,
    toIdentifierName: () => 'Nested',
    toIdentifierType: () => ({ type: 'class' }),
    toIndex: () => PetsResource
  })

  class NestedClass extends NestedClassBase {
    override toString(): string {
      return '(object):\n    pass'
    }
  }

  assertThrows(
    () => context.insertOperation({ projection: NestedClass, operation: getPets }),
    Error,
    'this Index does not hold that kind of declaration'
  )
})

Deno.test('an export path in another spelling merges with its plain twin', () => {
  // The trap: the engine registers `@/…`. A deferred import spelled `./…`
  // must move that statement, not add a second one.
  const context = toContext()

  context.insertModel(PetModel, toSchemaComponentRef('Pet' as RefName))

  register(context, {
    deferredImports: { './petstore/types/pet_status.py': ['PetStatus'] },
    destinationPath: '@/petstore/types/pet.py'
  })

  const file = `${context.getFile('@/petstore/types/pet.py')}`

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
        destinationPath: '@/petstore/types/pet.generated.py'
      }),
    Error,
    'settings.generatedSuffix'
  )
})

Deno.test('an import of a project file with no names stops the run', () => {
  const context = toContext()

  register(context, {
    imports: { '@/petstore/_client.py': [] },
    destinationPath: '@/petstore/resources/pets.py'
  })

  assertThrows(() => `${context.getFile('@/petstore/resources/pets.py')}`, Error, 'has no names')
})

Deno.test('a name that a file binds twice stops the run', () => {
  // The trap: Python accepts both imports and keeps the last one.
  const context = toContext()

  register(context, {
    imports: { pydantic: ['Field'], '@/petstore/types/field.py': ['Field'] },
    destinationPath: '@/petstore/types/form.py'
  })

  assertThrows(
    () => `${context.getFile('@/petstore/types/form.py')}`,
    Error,
    "binds the name 'Field' twice"
  )
})

const ORDER_FILE = '@/petstore/types/order.py'
const SHIP_TO = ['components', 'schemas', 'Order', 'properties', 'shipTo']
const SHIP_TO_SNAKE = ['components', 'schemas', 'Order', 'properties', 'ship_to']

/** The value of an inline class, with the place of its schema as a generator gives it. */
class InlineValue extends PySnippet {
  override toString(): string {
    return '(BaseModel):\n    pass'
  }
}

const toInlineValue = (context: GenerateContext, frames: string[]) =>
  new InlineValue({ context, stackTrail: new StackTrail(frames) })

const defineInline = (context: GenerateContext, frames: string[]) =>
  defineAndRegister(context, {
    identifier: createClass('OrderShipTo'),
    value: toInlineValue(context, frames),
    destinationPath: ORDER_FILE
  })

const findInline = (context: GenerateContext, frames: string[], name = 'OrderShipTo') =>
  findInlineClass(context, {
    name,
    stackTrail: new StackTrail(frames),
    destinationPath: ORDER_FILE
  })

Deno.test('findInlineClass gives a second walk of one schema the class of the first', () => {
  const context = toContext()

  assertEquals(findInline(context, SHIP_TO), undefined)

  const definition = defineInline(context, SHIP_TO)

  // The second walk has its own StackTrail object for the same place.
  assertStrictEquals(findInline(context, SHIP_TO), definition)
})

Deno.test('findInlineClass stops the run when the name is the class of another schema, in each order', () => {
  // The trap: `findDefinition` compares the name and the file only, so the
  // second schema got the class of the first, with the fields of the first.
  const pairs = [[SHIP_TO, SHIP_TO_SNAKE], [SHIP_TO_SNAKE, SHIP_TO]]

  pairs.forEach(([first, second]) => {
    const context = toContext()

    defineInline(context, first)

    const error = assertThrows(() => findInline(context, second), Error)

    // The message names the file, the class and both schemas.
    ;[ORDER_FILE, "'OrderShipTo'", '#/components/schemas/Order/properties/shipTo', '#/components/schemas/Order/properties/ship_to']
      .forEach(part => assertEquals(error.message.includes(part), true, `${part} in: ${error.message}`))
  })
})

Deno.test('findInlineClass never returns a definition that is not an inline class', () => {
  const context = toContext()

  // The definition of a component: the class of the file itself.
  context.insertModel(PetModel, toSchemaComponentRef('Pet' as RefName))

  assertThrows(
    () =>
      findInlineClass(context, {
        name: 'Pet',
        stackTrail: new StackTrail(['components', 'schemas', 'Pet', 'properties', '_']),
        destinationPath: '@/petstore/types/pet.py'
      }),
    Error,
    "two schemas for the class 'Pet'"
  )

  // A value with no place in the document.
  defineAndRegister(context, {
    identifier: createClass('OrderShipTo'),
    value: toInlineValue(context, []),
    destinationPath: ORDER_FILE
  })

  assertThrows(() => findInline(context, SHIP_TO), Error, 'a definition that is not an inline schema')
  // Two schemas with no place are not the same schema.
  assertThrows(() => findInline(context, []), Error, "two schemas for the class 'OrderShipTo'")
})
