import { assertEquals } from '@std/assert'
import { RubyArguments, RubyCall, RubyKeywordArgument } from '@/src/RubyArguments.ts'
import { RubyArray } from '@/src/RubyArray.ts'
import {
  RubyAssignment,
  RubyBlockCall,
  RubyGuarded,
  RubyHashRead,
  RubyInlineArguments,
  RubyInstanceVariable,
  RubyLocal,
  RubyMemoized,
  RubyNil,
  RubySend
} from '@/src/RubyExpression.ts'
import {
  RubyYardArray,
  RubyYardAttribute,
  RubyYardHash,
  RubyYardNilable,
  RubyYardUnion
} from '@/src/RubyYard.ts'
import { RubyNestedConstant } from '@/src/RubyConstant.ts'
import {
  RubyCase,
  RubyFallback,
  RubyString,
  RubyTernary,
  RubyWhen
} from '@/src/RubyControl.ts'
import { RubyAutoload, RubyRequire } from '@/src/RubyImport.ts'
import { RubySplat, RubySuper } from '@/src/RubyMethod.ts'
import { RubySymbol } from '@/src/RubySymbol.ts'
import { RubyYardParam, RubyYardReturn } from '@/src/RubyYard.ts'
import { RubyBody } from '@/src/RubyBody.ts'
import { RubyComment } from '@/src/RubyComment.ts'
import { RubyDoBlock } from '@/src/RubyDoBlock.ts'
import { RubyHash, RubyPair } from '@/src/RubyHash.ts'
import { RubyIndented } from '@/src/RubyIndented.ts'
import { RubyLateList, RubyList } from '@/src/RubyList.ts'
import {
  RubyKeywordParameter,
  RubyMethod,
  RubyMethodValue,
  RubyParameters,
  RubyPositionalParameter
} from '@/src/RubyMethod.ts'
import { RubyPathTemplate } from '@/src/RubyPathTemplate.ts'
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
  assertEquals(`${new RubyCall({ name: 'new', arguments: new RubyArguments(['id: 1']) })}`, 'new(\n  id: 1\n)')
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

Deno.test('RubyMethodValue renders what follows the name of a method', () => {
  assertEquals(
    `def get${new RubyMethodValue({
      parameters: [
        new RubyPositionalParameter({ name: 'id' }),
        new RubyPositionalParameter({ name: 'body', defaultValue: 'nil' }),
        new RubyKeywordParameter({ name: 'limit', defaultValue: 'nil' })
      ],
      statements: ['a = 1', undefined, 'a']
    })}`,
    'def get(id, body = nil, limit: nil)\n  a = 1\n  a\nend'
  )
  assertEquals(
    `def get${new RubyMethodValue({ statements: ['a', 'b'], separator: '\n\n' })}`,
    'def get\n  a\n\n  b\nend'
  )
})

Deno.test('RubyPathTemplate reads each parameter, and writes the other text as a string', () => {
  const template = new RubyPathTemplate({
    path: '/pets/{petId}/toys/{toy-id}',
    values: new Map([
      ['petId', 'escape(pet_id)'],
      ['toy-id', 'escape(toy_id)']
    ])
  })

  assertEquals(template.placeholders, ['petId', 'toy-id'])
  assertEquals(`${template}`, '"pets/#{escape(pet_id)}/toys/#{escape(toy_id)}"')
})

Deno.test('RubyPathTemplate escapes a quote and a hash of the path, and has no leading slash', () => {
  assertEquals(`${new RubyPathTemplate({ path: '/pets' })}`, '"pets"')
  assertEquals(`${new RubyPathTemplate({ path: '/' })}`, '""')
  assertEquals(new RubyPathTemplate({ path: '/pets' }).placeholders, [])
  assertEquals(
    `${new RubyPathTemplate({ path: '/a"b#$c/{id}', values: new Map([['id', 'id']]) })}`,
    String.raw`"a\"b\#$c/#{id}"`
  )
})

Deno.test('RubySend calls a method on a receiver, with or with no arguments', () => {
  const item = new RubyLocal('item')

  assertEquals(`${new RubySend({ subject: item, method: 'as_json' })}`, 'item.as_json')
  assertEquals(`${new RubySend({ subject: item, nilable: true, method: 'iso8601' })}`, 'item&.iso8601')
  assertEquals(
    `${new RubySend({ subject: 'Pet', method: 'from_hash', arguments: new RubyInlineArguments([item]) })}`,
    'Pet.from_hash(item)'
  )
  assertEquals(
    `${new RubySend({
      subject: new RubyInstanceVariable('client'),
      method: 'request',
      arguments: new RubyArguments(['method: :get'])
    })}`,
    '@client.request(\n  method: :get\n)'
  )
})

Deno.test('RubyBlockCall gives each element to a block of one line', () => {
  assertEquals(
    `${new RubyBlockCall({ subject: 'items', method: 'map', parameter: 'item', body: 'item.as_json' })}`,
    'items.map { |item| item.as_json }'
  )
  assertEquals(
    `${new RubyBlockCall({ subject: 'items', nilable: true, method: 'map', parameter: 'item', body: 'item' })}`,
    'items&.map { |item| item }'
  )
})

Deno.test('the small expressions render one form each', () => {
  const read = new RubyHashRead({ receiver: 'hash', key: 'ship#{to}' })

  assertEquals(`${read}`, 'hash["ship\\#{to}"]')
  assertEquals(`${new RubyGuarded({ subject: read, value: 'x', nilable: true })}`, 'hash["ship\\#{to}"] && x')
  assertEquals(`${new RubyAssignment({ target: 'response', value: 'x' })}`, 'response = x')
  assertEquals(`${new RubyMemoized({ name: 'pets', value: 'x' })}`, '@pets ||= x')
  assertEquals(`${new RubyNil()}`, 'nil')
  assertEquals(`${new RubySuper()}`, 'super')
  assertEquals(`${new RubyArray(['A', undefined, 'B'])}`, '[\n  A,\n  B\n]')
  assertEquals(`${new RubyArray([])}`, '[]')
})

Deno.test('the YARD types render an array, a hash and a value that can be nil', () => {
  assertEquals(`${new RubyYardArray('Pet')}`, 'Array<Pet>')
  assertEquals(`${new RubyYardHash('Integer')}`, 'Hash{String => Integer}')
  assertEquals(`${new RubyYardNilable({ type: 'Pet', nilable: true })}`, 'Pet, nil')
  assertEquals(`${new RubyYardNilable({ type: 'Pet', nilable: false })}`, 'Pet')
  assertEquals(`${new RubyYardUnion(['Cat', new RubyYardArray('Dog'), 'Cat'])}`, 'Cat, Array<Dog>')
  assertEquals(
    `${new RubyYardAttribute({ name: 'id', type: 'String', description: 'The id.' })}`,
    '@!attribute [r] id\n  @return [String] The id.'
  )
})

Deno.test('the constants and the lines that load a file render one form each', () => {
  assertEquals(`${new RubyNestedConstant({ owner: 'Order', name: 'Gift' })}`, 'Order::Gift')
  assertEquals(
    `${new RubyNestedConstant({ owner: new RubyNestedConstant({ owner: 'Order', name: 'Gift' }), name: 'Wrap' })}`,
    'Order::Gift::Wrap'
  )
  assertEquals(`${new RubyRequire('time')}`, 'require "time"')
  assertEquals(
    `${new RubyAutoload({ name: 'Pet', path: 'models/pet.rb' })}`,
    'autoload :Pet, ::File.expand_path("models/pet.rb", __dir__)'
  )
  assertEquals(`${new RubySplat()}`, '*')
  assertEquals(`${new RubySplat('args')}`, '*args')
})

Deno.test('the choices render one expression each', () => {
  const pet = new RubyLocal('pet')

  assertEquals(`${new RubyString('a"b#{c}')}`, String.raw`"a\"b\#{c}"`)
  assertEquals(`${new RubyFallback({ subject: 'hash["tags"]', fallback: new RubyArray([]) })}`, '(hash["tags"] || [])')
  assertEquals(
    `${new RubyTernary({ condition: 'pet.respond_to?(:as_json)', whenTrue: 'pet.as_json', whenFalse: pet })}`,
    '(pet.respond_to?(:as_json) ? pet.as_json : pet)'
  )
  assertEquals(
    `${new RubyCase({
      subject: 'pet["kind"]',
      branches: [
        new RubyWhen({ value: new RubyString('cat'), result: 'Cat.from_hash(pet)' }),
        undefined,
        new RubyWhen({ value: new RubyString('dog'), result: 'Dog.from_hash(pet)' })
      ],
      fallback: pet
    })}`,
    '(case pet["kind"] when "cat" then Cat.from_hash(pet) when "dog" then Dog.from_hash(pet) else pet end)'
  )
})

Deno.test('RubyLateList reads its items when it renders', () => {
  const items: string[] = []
  const list = new RubyLateList(items, { separator: ', ' })

  items.push('a', 'b')

  assertEquals(`${list}`, 'a, b')
})
