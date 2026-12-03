import { assertEquals, assertThrows } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { RubyConstantRef, RubyTopConstant } from '@/src/RubyConstant.ts'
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
import { RubyNamespace, RubyRootNamespace } from '@/src/RubyNamespace.ts'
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
  assertEquals(new RubyName('2fa').toConstant(), 'X2fa')
  assertEquals(new RubyName('2fa').toSnake(), 'x_2fa')
  // Digits keep the small letters that follow them: no `x_2_nd_line`.
  assertEquals(new RubyName('2nd line').toSnake(), 'x_2nd_line')
  assertEquals(new RubyName('3d_model').toSnake(), 'x_3d_model')
  assertEquals(new RubyName('2ndLine').toSnake(), 'x_2nd_line')
  assertEquals(new RubyName('3D').toSnake(), 'x_3_d')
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
    'autoload :Pet, ::File.expand_path("pet.rb", __dir__)'
  )
  assertEquals(ruby.toNameScope?.({ path: 'models/pet.rb' }), 'models')
})

Deno.test('RubyImport renders a library as a require', () => {
  assertEquals(`${RubyImport.fromConcise('time')}`, 'require "time"')
  assertEquals(RubyImport.fromConcise('time').group, 'library')
  assertEquals(RubyImport.fromConcise({ path: '@/pet.rb', name: 'Pet' }).group, 'project')
})

Deno.test('RubyRootNamespace names the root module after the folder of the project', () => {
  assertEquals(new RubyRootNamespace({ basePath: './lib/pet_store' }).name, 'PetStore')
  assertEquals(new RubyRootNamespace({ basePath: './2024-api' }).name, 'X2024Api')
  assertEquals(new RubyRootNamespace(undefined).name, 'Api')
  assertEquals(new RubyRootNamespace({ basePath: './' }).name, 'Api')
})

Deno.test('RubyNamespace gives a module for each folder below the root', () => {
  assertEquals(new RubyNamespace('@/pet.rb').names, [])
  assertEquals(new RubyNamespace('@/pet.rb').folder, '')
  assertEquals(new RubyNamespace('@/models/pet.rb').names, ['Models'])
  assertEquals(new RubyNamespace('models/v2-beta/pet.rb').names, ['Models', 'V2Beta'])
  assertEquals(new RubyNamespace('@/models/v2-beta/pet.rb').folder, 'models/v2-beta')
})

Deno.test('toInlineConstantName names an inline schema from its place in the document', () => {
  const stackTrail = new StackTrail(['components', 'schemas', 'Order', 'properties', 'shipTo'])

  assertEquals(toInlineConstantName(stackTrail), 'OrderShipTo')
  assertEquals(toInlineConstantName(stackTrail.clone().append('items')), 'OrderShipToItem')
})

Deno.test('toInlineConstantName leaves out the frames of the owner', () => {
  const owner = new StackTrail(['components', 'schemas', 'Order'])
  const inside = owner.clone().append(['properties', 'shipTo'])
  const outside = new StackTrail(['components', 'schemas', 'Tags', 'items'])

  assertEquals(toInlineConstantName(inside, owner), 'ShipTo')
  assertEquals(toInlineConstantName(inside.clone().append('items'), owner), 'ShipToItem')
  // A schema that is not inside the owner keeps its whole name.
  assertEquals(toInlineConstantName(outside, owner), 'TagsItem')
})

Deno.test('RubyFile writes the autoload of another folder in the module of that folder', () => {
  const file = new RubyFile({ path: 'pets_service.rb', settings: { basePath: './pet_store' } })

  file.addImports([
    new RubyImport({ path: '@/models/owner.rb', name: 'Owner' }),
    new RubyImport({ path: '@/models/pet.rb', name: 'Pet' }),
    new RubyImport({ path: '@/client.rb', name: 'Service' })
  ])

  assertEquals(
    `${file}`,
    `# frozen_string_literal: true

# Code generated by Skmtc. DO NOT EDIT.

module PetStore
  module Models
    autoload :Owner, ::File.expand_path("models/owner.rb", __dir__)
    autoload :Pet, ::File.expand_path("models/pet.rb", __dir__)
  end

  autoload :Service, ::File.expand_path("client.rb", __dir__)
end
`
  )
})

Deno.test('RubyFile nests the module of its folder in the root module', () => {
  const file = new RubyFile({ path: 'models/pet.rb', settings: { basePath: './pet_store' } })

  file.addImports([
    new RubyImport({ path: '@/models/owner.rb', name: 'Owner' }),
    new RubyImport({ path: '@/client.rb', name: 'Client' })
  ])

  assertEquals(
    `${file}`,
    `# frozen_string_literal: true

# Code generated by Skmtc. DO NOT EDIT.

module PetStore
  autoload :Client, ::File.expand_path("../client.rb", __dir__)

  module Models
    autoload :Owner, ::File.expand_path("owner.rb", __dir__)
  end
end
`
  )
})

Deno.test('RubyConstantRef names the modules of another folder only', () => {
  const pet = { name: 'Pet', path: '@/models/pet.generated.rb' }

  assertEquals(`${new RubyConstantRef({ ...pet, from: 'models/owner.rb' })}`, 'Pet')
  assertEquals(`${new RubyConstantRef({ ...pet, from: '@/pets_service.rb' })}`, 'Models::Pet')
  assertEquals(
    `${new RubyConstantRef({ name: 'Client', path: '@/client.rb', from: '@/models/pet.rb' })}`,
    'Client'
  )
  assertEquals(`${new RubyTopConstant('Data')}`, '::Data')
})

Deno.test('RubyName.toMember keeps a member apart from a method of every value', () => {
  assertEquals(new RubyName('class').toMember(), 'class_')
  assertEquals(new RubyName('hash').toMember(), 'hash_')
  assertEquals(new RubyName('shipTo').toMember(), 'ship_to')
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
