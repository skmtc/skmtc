import { assertEquals } from '@std/assert'
import { RubyArguments, RubyCall, RubyKeywordArgument } from '@/src/RubyArguments.ts'
import { RubySymbol } from '@/src/RubySymbol.ts'
import { RubyYardParam, RubyYardReturn } from '@/src/RubyYard.ts'
import { RubyBody } from '@/src/RubyBody.ts'
import { RubyComment } from '@/src/RubyComment.ts'
import { RubyDoBlock } from '@/src/RubyDoBlock.ts'
import { RubyHash, RubyPair } from '@/src/RubyHash.ts'
import { RubyIndented } from '@/src/RubyIndented.ts'
import { RubyList } from '@/src/RubyList.ts'
import { RubyKeywordParameter, RubyMethod, RubyParameters } from '@/src/RubyMethod.ts'
import { RubyReceiver } from '@/src/RubyReceiver.ts'

Deno.test('RubyList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${RubyList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${RubyList.toLines(['a', 'b'])}`, 'a\nb')
  assertEquals(`${RubyList.toEntries(['a', 'b'])}`, 'a,\nb')
  assertEquals(`${RubyList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
})

Deno.test('RubyIndented puts two spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new RubyIndented('a\n\nb')}`, '  a\n\n  b')
})

Deno.test('RubyBody renders its statements one level deeper, and the end', () => {
  assertEquals(`module A${new RubyBody(['B = 1', undefined, 'C = 2'])}`, 'module A\n  B = 1\n\n  C = 2\nend')
  assertEquals(`module A${new RubyBody(['B = 1', 'C = 2'], { separator: '\n' })}`, 'module A\n  B = 1\n  C = 2\nend')
  assertEquals(`module A${new RubyBody([undefined])}`, 'module A\nend')
})

Deno.test('RubyBody reads its statements when it renders', () => {
  // The trap: a list of members can grow after the constructor ran. A body
  // that copied the array would render no statement.
  const statements: string[] = []
  const body = new RubyBody(statements)

  statements.push('A = 1')

  assertEquals(`${body}`, '\n  A = 1\nend')
})

Deno.test('RubyDoBlock renders from do to end', () => {
  assertEquals(`Data.define(:id) ${new RubyDoBlock(['a', 'b'])}`, 'Data.define(:id) do\n  a\n\n  b\nend')
})

Deno.test('RubyComment renders each line as a comment, and nothing for no text', () => {
  assertEquals(`${new RubyComment('A pet.\n\nIt has an owner. ')}`, '# A pet.\n#\n# It has an owner.\n')
  assertEquals(`${new RubyComment('one\r\ntwo\rthree')}`, '# one\n# two\n# three\n')
  assertEquals(`${new RubyComment(undefined)}`, '')
  assertEquals(`${new RubyComment('  ')}`, '')
})

Deno.test('RubyComment leaves out a NUL and a byte order mark', () => {
  assertEquals(`${new RubyComment('A﻿ pet\0.')}`, '# A pet.\n')
  assertEquals(`${new RubyComment('\0 \0')}`, '')
})

Deno.test('RubyMethod renders its comment, its parameters and its body', () => {
  const method = new RubyMethod({
    name: 'initialize',
    documentation: '@param id [String]',
    parameters: [
      new RubyKeywordParameter({ name: 'id' }),
      new RubyKeywordParameter({ name: 'notes', defaultValue: 'nil' })
    ],
    statements: ['super']
  })

  assertEquals(`${method}`, '# @param id [String]\ndef initialize(id:, notes: nil)\n  super\nend')
})

Deno.test('RubyMethod has no parentheses for no parameter', () => {
  assertEquals(`${new RubyMethod({ name: 'to_h', statements: ['{}'] })}`, 'def to_h\n  {}\nend')
  assertEquals(`${new RubyParameters([undefined])}`, '')
})

Deno.test('RubyKeywordParameter keeps a default that is falsy', () => {
  assertEquals(`${new RubyKeywordParameter({ name: 'count', defaultValue: 0 })}`, 'count: 0')
  assertEquals(`${new RubyKeywordParameter({ name: 'text', defaultValue: '""' })}`, 'text: ""')
})

Deno.test('RubyArguments renders one argument on each line', () => {
  const values = new RubyArguments([
    new RubyKeywordArgument({ name: 'id', value: 'hash["id"]' }),
    new RubyKeywordArgument({ name: 'name', value: 'hash["name"]' })
  ])

  assertEquals(`new${values}`, 'new(\n  id: hash["id"],\n  name: hash["name"]\n)')
  assertEquals(`new${new RubyArguments([])}`, 'new()')
})

Deno.test('RubyHash renders one pair on each line, with the key as a string literal', () => {
  const hash = new RubyHash([
    new RubyPair({ key: 'shipTo', value: 'ship_to' }),
    new RubyPair({ key: 'a"#{b}', value: 'c' })
  ])

  assertEquals(`${hash}`, '{\n  "shipTo" => ship_to,\n  "a\\"\\#{b}" => c\n}')
  assertEquals(`${new RubyHash([])}`, '{}')
})

Deno.test('RubyReceiver writes safe navigation only for a value that can be nil', () => {
  assertEquals(`${new RubyReceiver({ subject: 'items', nilable: false })}map`, 'items.map')
  assertEquals(`${new RubyReceiver({ subject: 'items', nilable: true })}map`, 'items&.map')
})

Deno.test('RubyCall renders the name and then its arguments', () => {
  assertEquals(`${new RubyCall({ name: 'new', values: ['id: 1'] })}`, 'new(\n  id: 1\n)')
})

Deno.test('RubySymbol renders a name as a symbol', () => {
  assertEquals(`${new RubySymbol('ship_to')}`, ':ship_to')
})

Deno.test('a YARD tag renders its type, and its text only when it has one', () => {
  assertEquals(
    `${new RubyYardParam({ name: 'id', type: 'String', description: 'The id.' })}`,
    '@param id [String] The id.'
  )
  assertEquals(`${new RubyYardParam({ name: 'id', type: 'String, nil' })}`, '@param id [String, nil]')
  assertEquals(`${new RubyYardReturn({ type: 'Pet' })}`, '@return [Pet]')
  assertEquals(`${new RubyYardReturn({ type: 'Pet', description: ' ' })}`, '@return [Pet]')
})

Deno.test('a YARD tag indents each line of its text after the first', () => {
  assertEquals(
    `${new RubyYardReturn({ type: 'Hash', description: 'The object.\n\nFor JSON.' })}`,
    '@return [Hash] The object.\n\n  For JSON.'
  )
})
