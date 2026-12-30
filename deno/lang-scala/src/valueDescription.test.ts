import { assertThrows } from '@std/assert'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { RefParts } from '@skmtc/core/refFns'
import { nothing, Present } from '@skmtc/core/Nothing'
import { createCaseClass } from '@/src/createIdentifier.ts'
import { scala } from '@/src/ScalaLang.ts'
import { toScalaModelProjectionBase } from '@/src/toScalaModelProjectionBase.ts'

const ModelBase = toScalaModelProjectionBase({
  id: '@test/described',
  toIdentifierName: () => 'Cake',
  toIdentifierType: () => ({ type: 'caseClass' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/Cake.scala'),
})

class PlainModel extends ModelBase {
  description = 'A cake.'
}

class DescribedModel extends ModelBase {
  description = new Present('A cake.')
}

/** Only checked by the compiler, and never called. */
const _insertAll = (context: GenerateContextType, ref: RefParts): void => {
  context.insert({ projection: DescribedModel, ref })

  // @ts-expect-error a plain string is not a Maybe
  context.insert({ projection: PlainModel, ref })
}

Deno.test('a value with a plain string for its description fails, and the error names its class', () => {
  class Cake {
    description: unknown = 'A cake.'

    toString(): string {
      return '(id: Long)'
    }
  }

  // A definition reads one field of the context when it is made.
  const context = { capturesRender: false } as never
  // A generator can run without a type check.
  const value = new Cake() as unknown as GeneratedValue

  assertThrows(
    () => scala.toDefinition({ context, identifier: createCaseClass('Cake'), value, description: nothing }),
    Error,
    "The 'description' of 'Cake' is not a Maybe. Use 'new Present(...)'",
  )
})
