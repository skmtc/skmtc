import { assertEquals, assertThrows } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { RubyFile } from '@/src/RubyFile.ts'
import { RubyIdentifier } from '@/src/RubyIdentifier.ts'
import { RubyImport } from '@/src/RubyImport.ts'
import { ruby } from '@/src/RubyLang.ts'
import { RubyName } from '@/src/RubyName.ts'
import { RubyNameScope } from '@/src/RubyNameScope.ts'
import {
  createClass,
  createConstant,
  createMethod,
  createModule,
  toRubyEntityType
} from '@/src/createIdentifier.ts'
import { toInlineConstantName } from '@/src/toInlineConstantName.ts'
import { toNamespaceName } from '@/src/toNamespaceName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

Deno.test('RubyName writes the four forms of a name', () => {
  assertEquals(new RubyName('shippingAddress').toConstant(), 'ShippingAddress')
  assertEquals(new RubyName('shippingAddress').toSnake(), 'shipping_address')
  assertEquals(new RubyName('in-stock').toScreaming(), 'IN_STOCK')
  assertEquals(new RubyName('OrderItem').toFileName(), 'order_item')
})

Deno.test('RubyName keeps an acronym in capitals in a constant', () => {
  assertEquals(new RubyName('HTTPClient').toConstant(), 'HTTPClient')
  assertEquals(new RubyName('api_key').toConstant(), 'ApiKey')
  assertEquals(new RubyName('APIKey').toSnake(), 'api_key')
  assertEquals(new RubyName('petID').toSnake(), 'pet_id')
})

Deno.test('RubyName keeps the digits of a word with the word', () => {
  assertEquals(new RubyName('line1').toSnake(), 'line1')
  assertEquals(new RubyName('OAuth2Token').toSnake(), 'o_auth2_token')
  assertEquals(new RubyName('ipV4').toConstant(), 'IpV4')
})

Deno.test('RubyName gives a valid name for any text', () => {
  assertEquals(new RubyName('2fa').toConstant(), 'X2Fa')
  assertEquals(new RubyName('2fa').toSnake(), 'x_2_fa')
  // The trap: Ruby keeps `_1` to `_9` for the parameters of a block.
  assertEquals(new RubyName('+1').toSnake(), 'x_1')
  assertEquals(new RubyName('404').toScreaming(), 'X_404')
  assertEquals(new RubyName('+1').toConstant(), 'X1')
  assertEquals(new RubyName('').toConstant(), 'X')
  assertEquals(new RubyName('--').toScreaming(), 'X')
  // The trap: `_` alone is the name of a value that Ruby code does not read.
  assertEquals(new RubyName('_').toSnake(), 'x')
  assertEquals(new RubyName('').toFileName(), 'x')
  // A script with no capitals cannot start a constant.
  assertEquals(new RubyName('名前').toConstant(), 'X名前')
  assertEquals(new RubyName('名前').toSnake(), '名前')
})

Deno.test('RubyName keeps a variable from being a keyword', () => {
  assertEquals(new RubyName('class').toSnake(), 'class_')
  assertEquals(new RubyName('end').toSnake(), 'end_')
  assertEquals(new RubyName('Class').toConstant(), 'Class')
})

Deno.test('RubyNameScope gives the second claim of a name a number', () => {
  const names = new RubyNameScope(['to_h'])

  assertEquals(names.claim('user_id'), 'user_id')
  assertEquals(names.claim('user_id'), 'user_id2')
  assertEquals(names.claim('user_id'), 'user_id3')
  assertEquals(names.claim('to_h'), 'to_h2')
})

Deno.test('toStringLiteral writes no text of the document as code', () => {
  assertEquals(toStringLiteral('plain'), '"plain"')
  assertEquals(toStringLiteral('say "hi"\n'), '"say \\"hi\\"\\n"')
  // The trap: `#{…}` in double quotes runs as Ruby.
  assertEquals(toStringLiteral('#{exit}'), '"\\#{exit}"')
  assertEquals(toStringLiteral('#$0 #@a'), '"\\#$0 \\#@a"')
  assertEquals(toStringLiteral('a﻿b'), '"a\\uFEFFb"')
  assertEquals(toStringLiteral('\uD800'), '"�"')
})

Deno.test('each kind of identifier renders the head of its declaration', () => {
  assertEquals(`${createConstant('Pet')}`, 'Pet = ')
  assertEquals(`${createClass('Client')}`, 'class Client')
  assertEquals(`${createClass('NotFound', { superclass: 'Error' })}`, 'class NotFound < Error')
  assertEquals(`${createModule('PetStatus')}`, 'module PetStatus')
  assertEquals(`${createMethod('list_pets')}`, 'def list_pets')
})

Deno.test('toRubyEntityType refuses a kind of another language', () => {
  assertEquals(toRubyEntityType('module'), 'module')
  assertThrows(() => toRubyEntityType('interface'), Error, 'Unknown Ruby entity type: interface')
})

Deno.test('the Lang makes Ruby identifiers and imports, and scopes a name to its folder', () => {
  const identifier = ruby.toIdentifier({ name: 'Pet', type: 'constant' })

  assertEquals(identifier instanceof RubyIdentifier, true)
  assertEquals(
    `${ruby.toImport({ identifier, module: '@/models/pet.rb' })}`,
    'autoload :Pet, File.join(__dir__, "pet.rb")'
  )
  assertEquals(ruby.toNameScope?.({ path: 'models/pet.rb' }), 'models')
})

Deno.test('RubyImport renders a library as a require', () => {
  assertEquals(`${RubyImport.fromConcise('time')}`, 'require "time"')
  assertEquals(RubyImport.fromConcise('time').group, 'library')
  assertEquals(RubyImport.fromConcise({ path: '@/pet.rb', name: 'Pet' }).group, 'project')
})

Deno.test('toNamespaceName names the module after the folder', () => {
  assertEquals(toNamespaceName('@/pet.rb', { basePath: './lib/pet_store' }), 'PetStore')
  assertEquals(toNamespaceName('@/models/pet.rb', { basePath: './lib/pet_store' }), 'Models')
  assertEquals(toNamespaceName('@/pet.rb', { basePath: './2024-api' }), 'X2024Api')
  assertEquals(toNamespaceName('@/pet.rb', undefined), 'Api')
  assertEquals(toNamespaceName('@/pet.rb', { basePath: './' }), 'Api')
})

Deno.test('toInlineConstantName names an inline schema from its place in the document', () => {
  const stackTrail = new StackTrail(['components', 'schemas', 'Order', 'properties', 'shipTo'])

  assertEquals(toInlineConstantName(stackTrail), 'OrderShipTo')
  assertEquals(toInlineConstantName(stackTrail.clone().append('items')), 'OrderShipToItem')
})

Deno.test('RubyFile refuses an import of a file in another folder', () => {
  const file = new RubyFile({ path: 'pet.rb', settings: { basePath: './pets' } })

  assertThrows(
    () => file.addImports([new RubyImport({ path: '@/models/owner.rb', name: 'Owner' })]),
    Error,
    'in another Ruby module'
  )
})

Deno.test('RubyFile refuses a re-export', () => {
  const file = new RubyFile({ path: 'pet.rb', settings: undefined })

  file.addReExports([])

  assertThrows(
    () => file.addReExports([{ mergeKey: () => 'a', merge: other => other, toString: () => '' }]),
    Error,
    'Ruby has none'
  )
})
