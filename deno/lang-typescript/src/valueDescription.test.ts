import { assertEquals, assertThrows } from '@std/assert'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { OasOperation } from '@skmtc/core/OasOperation'
import type { RefParts } from '@skmtc/core/refFns'
import { nothing, Present } from '@skmtc/core/Nothing'
import { createClass } from './createIdentifier.ts'
import { toTsModelProjectionBase } from './toTsModelProjectionBase.ts'
import { toTsOasOperationProjectionBase } from './toTsOasOperationProjectionBase.ts'
import { toTsParamsProjectionBase } from './toTsParamsProjectionBase.ts'
import { typescript } from './tsLang.ts'

const context = {} as GenerateContextType

const ModelBase = toTsModelProjectionBase({
  id: '@test/described',
  toIdentifierName: () => 'Cake',
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/cake.ts')
})

const OperationBase = toTsOasOperationProjectionBase({
  id: '@test/described',
  toIdentifierName: () => 'getCake',
  toIdentifierType: () => ({ type: 'variable' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/cake.ts')
})

const ParamsBase = toTsParamsProjectionBase({
  id: '@test/described',
  toIdentifierName: () => 'client',
  toIdentifierType: () => ({ type: 'variable' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/client.ts')
})

class PlainModel extends ModelBase {
  description = 'A cake.'
}

class PlainOperation extends OperationBase {
  description = 'Gets a cake.'
}

class PlainParams extends ParamsBase {
  description = 'The client.'
}

class DescribedModel extends ModelBase {
  description = new Present('A cake.')
}

class DescribedParams extends ParamsBase {
  description = new Present('The client.')
}

/** Only checked by the compiler, and never called. */
const _insertAll = (operation: OasOperation, ref: RefParts): void => {
  context.insert({ projection: DescribedModel, ref })
  context.insert({ projection: DescribedParams, params: undefined })

  // @ts-expect-error a plain string is not a Maybe
  context.insert({ projection: PlainModel, ref })
  // @ts-expect-error a plain string is not a Maybe
  context.insert({ projection: PlainOperation, operation })
  // @ts-expect-error a plain string is not a Maybe
  context.insert({ projection: PlainParams, params: undefined })
}

Deno.test('a value with a plain string for its description fails, and the error names its class', () => {
  class Models {
    description: unknown = 'The models.'

    toString(): string {
      return '{}'
    }
  }

  // A generator can run without a type check.
  const value = new Models() as unknown as GeneratedValue

  assertThrows(
    () => typescript.toDefinition({ context, identifier: createClass('Models'), value, description: nothing }),
    Error,
    "The 'description' of 'Models' is not a Maybe. Use 'new Present(...)'"
  )
})

Deno.test('the description of a value can be a producer, which the JSDoc reads when it renders', () => {
  const lines: string[] = []
  const value = { description: new Present({ toString: () => lines.join('\n') }), toString: () => '{}' }
  const definition = typescript.toDefinition({
    context,
    identifier: createClass('Models'),
    value,
    description: nothing
  })

  lines.push('One.', 'Two.')

  assertEquals(`${definition}`, '/**\n * One.\n * Two.\n */\nexport class Models {}\n')
})
