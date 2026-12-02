import { assertEquals, assertThrows } from '@std/assert'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftBlock } from '@/src/SwiftBlock.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'
import { SwiftEnumCase } from '@/src/SwiftEnumCase.ts'
import { SwiftIndented } from '@/src/SwiftIndented.ts'
import { SwiftInheritance } from '@/src/SwiftInheritance.ts'
import { SwiftInitializer, SwiftParameter } from '@/src/SwiftInitializer.ts'
import { SwiftList } from '@/src/SwiftList.ts'
import { SwiftOptional } from '@/src/SwiftOptional.ts'
import { SwiftProperty } from '@/src/SwiftProperty.ts'
import { SwiftStringCase } from '@/src/SwiftStringCase.ts'
import { SwiftTypeBody } from '@/src/SwiftTypeBody.ts'

Deno.test('SwiftList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${SwiftList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${SwiftList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
  assertEquals(`${SwiftList.toLines(['a', 'b'])}`, 'a\nb')
  assertEquals(`${SwiftList.toParameters(['a: A', 'b: B'])}`, 'a: A,\nb: B')
})

Deno.test('SwiftIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new SwiftIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('SwiftBlock renders braces, and {} for no statements', () => {
  assertEquals(`${new SwiftBlock(['let a = 1', undefined, 'return a'])}`, '{\n    let a = 1\n    return a\n}')
  assertEquals(`${new SwiftBlock(['a', 'b'], { separator: '\n\n' })}`, '{\n    a\n\n    b\n}')
  assertEquals(`${new SwiftBlock([undefined])}`, '{}')
})

Deno.test('SwiftBlock reads its statements when it renders', () => {
  // The trap: a list can get its members after the constructor ran. A
  // block that copied the array would render `{}`.
  const statements: string[] = []
  const block = new SwiftBlock(statements)

  statements.push('return nil')

  assertEquals(`${block}`, '{\n    return nil\n}')
})

Deno.test('SwiftComment renders each line as documentation, and nothing for no text', () => {
  assertEquals(
    `${new SwiftComment('A pet.\n\nIt has an owner. ')}`,
    '/// A pet.\n///\n/// It has an owner.\n'
  )
  assertEquals(`${new SwiftComment(undefined)}`, '')
  assertEquals(`${new SwiftComment('  ')}`, '')
  assertEquals(`${new SwiftComment('A\0 pet.')}`, '/// A pet.\n')
})

Deno.test('SwiftAccess is public unless the declaration is not exported', () => {
  assertEquals(`${new SwiftAccess()}`, 'public ')
  assertEquals(`${new SwiftAccess({ exported: false })}`, '')
})

Deno.test('SwiftOptional adds the question mark', () => {
  assertEquals(`${new SwiftOptional({ type: 'String', optional: true })}`, 'String?')
  assertEquals(`${new SwiftOptional({ type: '[Pet]', optional: false })}`, '[Pet]')
})

Deno.test('SwiftInheritance renders the types after a colon, and nothing for none', () => {
  assertEquals(`${new SwiftInheritance(['String', undefined, 'Codable'])}`, ': String, Codable')
  assertEquals(`${new SwiftInheritance([])}`, '')
})

Deno.test('SwiftProperty renders its comment above it', () => {
  assertEquals(
    `${new SwiftProperty({ name: 'id', type: 'String', description: 'The id.' })}`,
    '/// The id.\npublic var id: String'
  )
  assertEquals(
    `${new SwiftProperty({ name: '`class`', type: 'String?', exported: false })}`,
    'var `class`: String?'
  )
})

Deno.test('SwiftParameter renders its default value', () => {
  assertEquals(`${new SwiftParameter({ name: 'id', type: 'String' })}`, 'id: String')
  assertEquals(
    `${new SwiftParameter({ name: 'notes', type: 'String?', defaultValue: 'nil' })}`,
    'notes: String? = nil'
  )
  // The trap: `0` and `false` are values.
  assertEquals(`${new SwiftParameter({ name: 'count', type: 'Int', defaultValue: 0 })}`, 'count: Int = 0')
})

Deno.test('SwiftInitializer renders one parameter on each line', () => {
  const initializer = new SwiftInitializer({
    parameters: [
      new SwiftParameter({ name: 'id', type: 'String' }),
      new SwiftParameter({ name: 'notes', type: 'String?', defaultValue: 'nil' })
    ],
    statements: ['self.id = id', 'self.notes = notes']
  })

  assertEquals(
    `${initializer}`,
    `public init(
    id: String,
    notes: String? = nil
) {
    self.id = id
    self.notes = notes
}`
  )
})

Deno.test('SwiftInitializer with no parameter is one line', () => {
  assertEquals(`${new SwiftInitializer({ parameters: [], statements: [] })}`, 'public init() {}')
})

Deno.test('SwiftEnumCase renders a raw value or a payload', () => {
  assertEquals(`${new SwiftEnumCase({ name: 'shipped' })}`, 'case shipped')
  assertEquals(
    `${new SwiftEnumCase({ name: 'inProgress', rawValue: '"in_progress"' })}`,
    'case inProgress = "in_progress"'
  )
  assertEquals(`${new SwiftEnumCase({ name: 'cat', payload: 'Cat' })}`, 'case cat(Cat)')
  // The trap: `0` is a raw value.
  assertEquals(`${new SwiftEnumCase({ name: 'none', rawValue: 0 })}`, 'case none = 0')
})

Deno.test('SwiftEnumCase refuses a raw value with a payload', () => {
  assertThrows(
    () => new SwiftEnumCase({ name: 'cat', rawValue: '"cat"', payload: 'Cat' }),
    Error,
    "The case 'cat' has a raw value and a payload"
  )
})

Deno.test('SwiftStringCase writes the string only where the name is not the string', () => {
  assertEquals(`${new SwiftStringCase({ name: 'shipped', value: 'shipped' })}`, 'case shipped')
  assertEquals(
    `${new SwiftStringCase({ name: 'inProgress', value: 'in_progress' })}`,
    'case inProgress = "in_progress"'
  )
  // A keyword in backticks is not its string.
  assertEquals(
    `${new SwiftStringCase({ name: '`default`', value: 'default' })}`,
    'case `default` = "default"'
  )
  assertEquals(`${new SwiftStringCase({ name: 'value', value: '' })}`, 'case value = ""')
})

Deno.test('SwiftTypeBody renders what the type inherits from, and its members', () => {
  const body = new SwiftTypeBody({
    inherits: ['Codable', 'Sendable'],
    members: [new SwiftProperty({ name: 'id', type: 'String' }), undefined, 'public init() {}']
  })

  assertEquals(
    `${body}`,
    `: Codable, Sendable {
    public var id: String

    public init() {}
}`
  )
})

Deno.test('SwiftTypeBody with no member and no parent is empty braces', () => {
  assertEquals(`${new SwiftTypeBody({ members: [] })}`, ' {}')
})
