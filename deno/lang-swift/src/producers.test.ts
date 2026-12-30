import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals, assertThrows } from '@std/assert'
import { createEnum, createStruct } from '@/src/createIdentifier.ts'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftArrayType } from '@/src/SwiftArrayType.ts'
import { SwiftComputedProperty } from '@/src/SwiftComputedProperty.ts'
import { SwiftDictionaryType } from '@/src/SwiftDictionaryType.ts'
import { SwiftExtension } from '@/src/SwiftExtension.ts'
import { SwiftGenericType } from '@/src/SwiftGenericType.ts'
import { SwiftName } from '@/src/SwiftName.ts'
import { SwiftNestedTypes } from '@/src/SwiftTypeScope.ts'
import { SwiftBlock } from '@/src/SwiftBlock.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'
import { SwiftEnumCase } from '@/src/SwiftEnumCase.ts'
import { SwiftIndented } from '@/src/SwiftIndented.ts'
import { SwiftInheritance } from '@/src/SwiftInheritance.ts'
import { SwiftAssignment } from '@/src/SwiftAssignment.ts'
import { SwiftInitializer } from '@/src/SwiftInitializer.ts'
import { SwiftParameter } from '@/src/SwiftParameter.ts'
import { SwiftOptional } from '@/src/SwiftOptional.ts'
import { SwiftProperty } from '@/src/SwiftProperty.ts'
import { SwiftStringCase } from '@/src/SwiftStringCase.ts'
import { SwiftTypeBody } from '@/src/SwiftTypeBody.ts'

Deno.test('SwiftIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new SwiftIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('SwiftBlock renders braces, and {} for no statements', () => {
  assertEquals(`${new SwiftBlock(['let a = 1', nothing, 'return a'])}`, '{\n    let a = 1\n    return a\n}')
  assertEquals(`${new SwiftBlock(['a', 'b'], { separator: '\n\n' })}`, '{\n    a\n\n    b\n}')
  assertEquals(`${new SwiftBlock([nothing])}`, '{}')
})

Deno.test('SwiftComment renders each line as documentation, and nothing for no text', () => {
  assertEquals(
    `${new SwiftComment(new Present('A pet.\n\nIt has an owner. '))}`,
    '/// A pet.\n///\n/// It has an owner.\n'
  )
  assertEquals(`${new SwiftComment(nothing)}`, '')
  assertEquals(`${new SwiftComment(new Present('  '))}`, '')
  assertEquals(`${new SwiftComment(new Present('A\0 pet.'))}`, '/// A pet.\n')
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
  assertEquals(`${new SwiftInheritance(['String', nothing, 'Codable'])}`, ': String, Codable')
  assertEquals(`${new SwiftInheritance([])}`, '')
})

Deno.test('SwiftProperty renders its comment above it', () => {
  assertEquals(
    `${new SwiftProperty({ name: 'id', type: 'String', description: new Present('The id.') })}`,
    '/// The id.\npublic var id: String'
  )
  assertEquals(
    `${new SwiftProperty({ name: '`class`', type: 'String?', exported: false, description: nothing })}`,
    'var `class`: String?'
  )
})

Deno.test('SwiftParameter that is optional has the default nil', () => {
  assertEquals(`${new SwiftParameter({ name: 'id', type: 'String' })}`, 'id: String')
  assertEquals(
    `${new SwiftParameter({ name: 'notes', type: 'String?', optional: true })}`,
    'notes: String? = nil'
  )
})

Deno.test('SwiftInitializer renders one parameter on each line', () => {
  const initializer = new SwiftInitializer({
    parameters: [
      new SwiftParameter({ name: 'id', type: 'String' }),
      new SwiftParameter({ name: 'notes', type: 'String?', optional: true })
    ],
    statements: [new SwiftAssignment('id'), new SwiftAssignment('notes')]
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
  assertEquals(`${new SwiftEnumCase({ name: 'shipped', rawValue: nothing, payload: nothing })}`, 'case shipped')
  assertEquals(
    `${new SwiftEnumCase({ name: 'inProgress', rawValue: new Present('"in_progress"'), payload: nothing })}`,
    'case inProgress = "in_progress"'
  )
  assertEquals(`${new SwiftEnumCase({ name: 'cat', rawValue: nothing, payload: new Present('Cat') })}`, 'case cat(Cat)')
  // The trap: `0` is a raw value.
  assertEquals(`${new SwiftEnumCase({ name: 'none', rawValue: new Present(0), payload: nothing })}`, 'case none = 0')
})

Deno.test('SwiftEnumCase refuses a raw value with a payload', () => {
  assertThrows(
    () => new SwiftEnumCase({ name: 'cat', rawValue: new Present('"cat"'), payload: new Present('Cat') }),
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
  // The backticks of a keyword are not a part of the name.
  assertEquals(`${new SwiftStringCase({ name: '`default`', value: 'default' })}`, 'case `default`')
  assertEquals(
    `${new SwiftStringCase({ name: '`default`', value: 'Default' })}`,
    'case `default` = "Default"'
  )
  assertEquals(`${new SwiftStringCase({ name: 'value', value: '' })}`, 'case value = ""')
})

Deno.test('SwiftTypeBody renders what the type inherits from, and its members', () => {
  const body = new SwiftTypeBody({
    inherits: ['Codable', 'Sendable'],
    members: [
      new SwiftProperty({ name: 'id', type: 'String', description: nothing }),
      nothing,
      'public init() {}'
    ]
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

Deno.test('SwiftProperty that is constant is a let', () => {
  assertEquals(
    `${new SwiftProperty({
      name: 'client',
      type: 'APIClient',
      exported: false,
      constant: true,
      description: nothing
    })}`,
    'let client: APIClient'
  )
})

Deno.test('SwiftComputedProperty renders its expression in braces, with its comment above', () => {
  assertEquals(
    `${new SwiftComputedProperty({
      name: 'pets',
      type: 'PetsService',
      value: 'PetsService(client: self)',
      description: new Present('The pets.')
    })}`,
    '/// The pets.\npublic var pets: PetsService { PetsService(client: self) }'
  )
})

Deno.test('SwiftExtension renders the members of a type outside its declaration', () => {
  assertEquals(
    `${new SwiftExtension({ type: 'APIClient', members: ['var a: Int { 1 }', 'var b: Int { 2 }'] })}`,
    `extension APIClient {
    var a: Int { 1 }

    var b: Int { 2 }
}`
  )
})

Deno.test('the type producers write an array, a dictionary and a generic type', () => {
  assertEquals(`${new SwiftArrayType('Pet')}`, '[Pet]')
  assertEquals(`${new SwiftDictionaryType(new SwiftArrayType('Pet'))}`, '[String: [Pet]]')
  assertEquals(`${new SwiftGenericType({ name: 'Indirect', argument: 'Category' })}`, 'Indirect<Category>')
})

Deno.test('SwiftAssignment stores a parameter in the property of its name', () => {
  assertEquals(`${new SwiftAssignment('`class`')}`, 'self.`class` = `class`')
})

Deno.test('SwiftComment reads a producer when it renders', () => {
  const parts = ['Find a pet.']
  const comment = new SwiftComment(new Present({ toString: () => parts.join('\n\n') }))

  parts.push('GET /pets')

  assertEquals(`${comment}`, '/// Find a pet.\n///\n/// GET /pets\n')
})

Deno.test('SwiftNestedTypes names a type from its parts and keeps it for its parent', () => {
  // A definition reads one field of the context when it is made.
  const context = { capturesRender: false } as never
  const scope = new SwiftNestedTypes({ context, toTypeName: text => new SwiftName(text).toType() })

  const name = scope
    .toChild('lines')
    .toChild('Item')
    .declare({ createIdentifier: createStruct, value: new SwiftTypeBody({ members: [] }) })

  const second = scope.toChild('`class`').declare({ createIdentifier: createEnum, value: ' {}' })

  assertEquals([name, second], ['LinesItem', 'Class'])
  assertEquals(scope.definitions.map(String), ['public struct LinesItem {}', 'public enum Class {}'])
})
