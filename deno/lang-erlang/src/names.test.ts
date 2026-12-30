import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'
import { assertEquals, assertThrows } from '@std/assert'
import { ErlangAtom } from '@/src/ErlangAtom.ts'
import { ErlangBinary } from '@/src/ErlangBinary.ts'
import { ErlangFile } from '@/src/ErlangFile.ts'
import { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { erlang, MODULE_SCOPE } from '@/src/ErlangLang.ts'
import { ErlangName } from '@/src/ErlangName.ts'
import { ErlangSignature } from '@/src/ErlangSignature.ts'
import { ErlangString } from '@/src/ErlangString.ts'
import { ErlangVariable } from '@/src/ErlangVariable.ts'
import { createFunction, createModule, createType } from '@/src/createIdentifier.ts'
import { isPlainAtom } from '@/src/keywords.ts'
import { toModuleName } from '@/src/toModuleName.ts'

Deno.test('ErlangName writes a module name in lower case with underscores', () => {
  assertEquals(new ErlangName('PetStatus').toAtom(), 'pet_status')
  assertEquals(new ErlangName('HTTPServer').toAtom(), 'http_server')
  assertEquals(new ErlangName('pet-id').toAtom(), 'pet_id')
  assertEquals(new ErlangName('petId2').toAtom(), 'pet_id_2')
})

Deno.test('ErlangName gives a plain atom for any text', () => {
  assertEquals(new ErlangName('2fa').toAtom(), 'x2_fa')
  assertEquals(new ErlangName('').toAtom(), 'x')
  assertEquals(new ErlangName('+1').toAtom(), 'x1')
  // The trap: `end` closes a block, and is not a name.
  assertEquals(new ErlangName('End').toAtom(), 'end_')
  assertEquals(new ErlangName('Maybe').toAtom(), 'maybe_')
  // A module name is ASCII: an accent goes, and a letter of another script gives nothing.
  assertEquals(new ErlangName('Café').toAtom(), 'cafe')
  assertEquals(new ErlangName('名前').toAtom(), 'x')

  const texts = ['2fa', '', '+1', 'End', 'Café', '名前', 'PetStatus']

  assertEquals(
    texts.map((text) => isPlainAtom(new ErlangName(text).toAtom())),
    texts.map(() => true),
  )
})

Deno.test('ErlangVariable has its own name at each depth', () => {
  assertEquals(`${new ErlangVariable({ name: 'Value', depth: 0 })}`, 'Value')
  // The trap: Erlang warns about an inner variable with the name of an outer one.
  assertEquals(`${new ErlangVariable({ name: 'Value', depth: 2 })}`, 'Value2')
})

Deno.test('ErlangAtom keeps the text and quotes what Erlang does not read as an atom', () => {
  assertEquals(`${new ErlangAtom('pending')}`, 'pending')
  assertEquals(`${new ErlangAtom('pet_id@1')}`, 'pet_id@1')
  assertEquals(`${new ErlangAtom('shippingAddress')}`, 'shippingAddress')
  assertEquals(`${new ErlangAtom('ShippingAddress')}`, "'ShippingAddress'")
  assertEquals(`${new ErlangAtom('in-progress')}`, "'in-progress'")
  assertEquals(`${new ErlangAtom('+1')}`, "'+1'")
  assertEquals(`${new ErlangAtom('')}`, "''")
  assertEquals(`${new ErlangAtom('end')}`, "'end'")
  assertEquals(`${new ErlangAtom("it's")}`, "'it\\'s'")
  assertEquals(`${new ErlangAtom('名前')}`, "'名前'")
})

Deno.test('ErlangAtom refuses text that an atom cannot hold', () => {
  assertEquals(`${new ErlangAtom('x'.repeat(255))}`, 'x'.repeat(255))
  // The trap: the Erlang compiler stops at an atom of 256 characters (`illegal atom`).
  assertThrows(() => new ErlangAtom('x'.repeat(256)), Error, 'at most 255 characters')
})

Deno.test('ErlangAtom counts an emoji as one character, as Erlang does', () => {
  const emoji = '😀'.repeat(200)

  // 200 characters, and 400 units of UTF-16: `erlc` takes the atom.
  assertEquals(`${new ErlangAtom(emoji)}`, `'${emoji}'`)
  assertEquals(ErlangAtom.toLength(emoji), 200)
  assertThrows(() => new ErlangAtom('😀'.repeat(256)), Error, 'this text has 256')
})

Deno.test('ErlangName writes the name of a variable', () => {
  assertEquals(new ErlangName('petId').toVariable(), 'PetId')
  assertEquals(new ErlangName('pet-id').toVariable(), 'PetId')
  assertEquals(new ErlangName('X-Request-ID').toVariable(), 'XRequestId')
  assertEquals(new ErlangName('end').toVariable(), 'End')
  assertEquals(new ErlangName('2fa').toVariable(), 'X2Fa')
  assertEquals(new ErlangName('').toVariable(), 'X')
})

Deno.test('ErlangString writes a string that Erlang reads back', () => {
  assertEquals(`${new ErlangString('a"b\\c\n')}`, '"a\\"b\\\\c\\n"')
  assertEquals(`${new ErlangString("it's")}`, '"it\'s"')
  assertEquals(`${new ErlangString('a\u0001b')}`, '"a\\x{1}b"')
  // Half of a surrogate pair is U+FFFD.
  assertEquals(`${new ErlangString('a\uD83Db')}`, '"a�b"')
})

Deno.test('ErlangBinary gives text outside ASCII the type utf8', () => {
  assertEquals(`${new ErlangBinary('status')}`, '<<"status">>')
  assertEquals(`${new ErlangBinary('a"b')}`, '<<"a\\"b">>')
  // The trap: with no type, Erlang takes one byte from each character.
  assertEquals(`${new ErlangBinary('名前')}`, '<<"名前"/utf8>>')
})

Deno.test('toModuleName is the name of the file', () => {
  assertEquals(toModuleName('@/order_model.erl'), 'order_model')
  assertEquals(toModuleName('@/src/models/order_model.erl'), 'order_model')
})

Deno.test('toModuleName refuses a file that cannot be a module', () => {
  // The trap: the default suffix of generated files puts a dot in the name.
  assertThrows(
    () => toModuleName('@/order_model.generated.erl'),
    Error,
    'set settings.generatedSuffix to ""',
  )
  assertThrows(() => toModuleName('@/OrderModel.erl'), Error, 'ErlangName(name).toAtom()')
  assertThrows(() => toModuleName('@/end.erl'), Error, 'is not a plain atom')
  assertThrows(() => toModuleName('@/order_model.go'), Error, "ends in '.erl'")
})

Deno.test('an identifier renders the head of its declaration', () => {
  assertEquals(`${createModule('order_model')}`, '')
  assertEquals(`${createType('order_id')}`, '-type order_id() :: ')
  assertEquals(`${createFunction('decode', { arity: 1 })}`, '')
})

Deno.test('an identifier is keyed by its kind, its name and its arity', () => {
  assertEquals(createType('t').declarationKey(), 'type t/0')
  assertEquals(createFunction('t', { arity: 0 }).declarationKey(), 'function t/0')
  assertEquals(createFunction('t', { arity: 2 }).declarationKey(), 'function t/2')
  assertEquals(`${new ErlangSignature(createFunction('decode', { arity: 1 }))}`, 'decode/1')
})

Deno.test('a function with no arity stops the run', () => {
  assertThrows(
    () => new ErlangIdentifier({ name: 'decode', type: 'function' }),
    Error,
    "The function 'decode' has no arity",
  )
})

Deno.test('the Lang makes Erlang identifiers and refuses a kind of another language', () => {
  const identifier = erlang.toIdentifier({ name: 'decode', type: 'function', typeName: '1' })

  assertEquals(identifier instanceof ErlangIdentifier, true)
  assertEquals(identifier.declarationKey(), 'function decode/1')
  assertThrows(
    () => erlang.toIdentifier({ name: 'Pet', type: 'class' }),
    Error,
    'Unknown Erlang entity type: class',
  )
})

Deno.test('every model name is in one scope, whatever its folder', () => {
  assertEquals(erlang.toNameScope?.({ path: '@/models/pet_model.erl' }), MODULE_SCOPE)
  assertEquals(erlang.toNameScope?.({ path: '@/api/pet_model.erl' }), MODULE_SCOPE)
})

Deno.test('a file renders custom content in place of the notice', () => {
  const file = new ErlangFile({ path: normalizeWorkspacePath('@/order_model.erl'), settings: fillers.RunSettings })

  file.custom = new Present('%% Written by hand.')

  assertEquals(`${file}`.startsWith('%% Written by hand.\n-module(order_model).\n'), true)
})

Deno.test('a file is the module that its name says', () => {
  const file = new ErlangFile({ path: normalizeWorkspacePath('@/order_model.erl'), settings: fillers.RunSettings })

  assertEquals(file.moduleName, 'order_model')
  assertEquals(
    `${file}`.startsWith('%% Code generated by Skmtc. DO NOT EDIT.\n-module(order_model).\n'),
    true,
  )
  assertEquals(
    `${erlang.toImport({ identifier: createModule('pet_model'), module: '@/pet_model.erl' })}`,
    '',
  )
})
