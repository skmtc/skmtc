import { List } from '@skmtc/core/List'
import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import { PyBody } from '@/src/PyBody.ts'
import { PyCall, PyKeywordArgument } from '@/src/PyCall.ts'
import { PyClassValue } from '@/src/PyClassValue.ts'
import { PyDict, PyDictEntry } from '@/src/PyDict.ts'
import { PyDocstring } from '@/src/PyDocstring.ts'
import { PyFunctionValue } from '@/src/PyFunctionValue.ts'
import { PyIndented } from '@/src/PyIndented.ts'
import { PyParameter } from '@/src/PyParameter.ts'
import { PyParameters } from '@/src/PyParameters.ts'
import { PySubscript } from '@/src/PySubscript.ts'

Deno.test('PyIndented indents each line and leaves an empty line empty', () => {
  assertEquals(`${new PyIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('PyBody renders pass for an empty block', () => {
  assertEquals(`${new PyBody([], { description: nothing })}`, '    pass')
  assertEquals(`${new PyBody([nothing], { description: nothing })}`, '    pass')
  assertEquals(`${new PyBody([], { description: new Present('Doc.') })}`, '    """Doc."""')
})

Deno.test('PyBody reads its statements when it renders', () => {
  // The trap: an Index gets its members after its constructor ran. A body
  // that copied the array in its constructor would render `pass`.
  const members: string[] = []
  const body = new PyBody(members, { description: nothing, separator: '\n\n' })

  members.push('def a(self) -> None:\n    pass', 'def b(self) -> None:\n    pass')

  assertEquals(
    `${body}`,
    '    def a(self) -> None:\n        pass\n\n    def b(self) -> None:\n        pass'
  )
})

Deno.test('PyBody has no docstring for a description that is nothing', () => {
  assertEquals(`${new PyBody(['return 1'], { description: nothing })}`, '    return 1')
  assertEquals(`${new PyBody(['return 1'], { description: new Present('Doc.') })}`, '    """Doc."""\n    return 1')
})

Deno.test('PyBody reads a description that arrives later, and has no docstring until then', () => {
  const texts: string[] = []
  const body = new PyBody(['return 1'], { description: new Present(new List(texts)) })

  assertEquals(`${body}`, '    return 1')

  texts.push('Doc.')

  assertEquals(`${body}`, '    """Doc."""\n    return 1')
})

Deno.test('PyDocstring escapes a closing quote', () => {
  assertEquals(`${new PyDocstring('A pet.')}`, '"""A pet."""')
  assertEquals(`${new PyDocstring('ends """ here"')}`, '"""ends \\"\\"\\" here\\""""')
  // The trap: a text that ends with three quotes. Each rule alone escapes
  // the last quote, and two escapes leave it open.
  assertEquals(`${new PyDocstring('See """')}`, '"""See ""\\""""')
  assertEquals(`${new PyDocstring('"""')}`, '"""""\\""""')
})

Deno.test('PyParameters adds the * marker only before a keyword-only parameter', () => {
  const self = new PyParameter({ name: 'self', type: nothing, defaultValue: nothing })
  const petId = new PyParameter({ name: 'pet_id', type: new Present('str'), defaultValue: nothing })
  const limit = new PyParameter({
    name: 'limit',
    type: new Present('int | None'),
    defaultValue: new Present('None')
  })

  assertEquals(`${new PyParameters({ positional: [self, petId] })}`, 'self, pet_id: str')
  // The trap: an absent keyword-only parameter must not leave a bare `*`.
  assertEquals(`${new PyParameters({ positional: [self], keywordOnly: [nothing] })}`, 'self')
  assertEquals(
    `${new PyParameters({ positional: [self], keywordOnly: [limit] })}`,
    'self, *, limit: int | None = None'
  )
})

Deno.test('PyClassValue renders bases, docstring and indented members', () => {
  const value = new PyClassValue({
    bases: ['BaseModel'],
    description: new Present('A pet.'),
    members: ['id: int', 'name: str']
  })

  assertEquals(`class Pet${value}`, 'class Pet(BaseModel):\n    """A pet."""\n    id: int\n    name: str')
})

Deno.test('PyFunctionValue renders a signature and an indented body', () => {
  const value = new PyFunctionValue({
    parameters: new PyParameters({ positional: [new PyParameter({ name: 'self', type: nothing, defaultValue: nothing })] }),
    returnType: 'Pet',
    description: nothing,
    statements: [
      new PyCall({
        callee: 'return self._client.request',
        args: [
          '"get"',
          new PyKeywordArgument({
            name: 'query',
            value: new PyDict([new PyDictEntry({ key: 'page-size', value: 'page_size' })])
          }),
          new PyKeywordArgument({
            name: 'cast_to',
            value: new PySubscript({ value: 'list', items: ['Pet'] })
          })
        ]
      })
    ]
  })

  assertEquals(
    `def list${value}`,
    'def list(self) -> Pet:\n' +
      '    return self._client.request("get", query={"page-size": page_size}, cast_to=list[Pet])'
  )
})
