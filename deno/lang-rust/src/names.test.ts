import { StackTrail } from '@skmtc/core/StackTrail'
import { assertEquals, assertThrows } from '@std/assert'
import { RsFile } from '@/src/RsFile.ts'
import { RsIdentifier } from '@/src/RsIdentifier.ts'
import { RsImport } from '@/src/RsImport.ts'
import { RsModule } from '@/src/RsModule.ts'
import { RsModulePath } from '@/src/RsModulePath.ts'
import { RsName } from '@/src/RsName.ts'
import { RsNameScope } from '@/src/RsNameScope.ts'
import {
  createAlias,
  createAsyncFunction,
  createConst,
  createEnum,
  createFunction,
  createImpl,
  createStruct,
  toRsEntityType
} from '@/src/createIdentifier.ts'
import { toInlineTypeName } from '@/src/toInlineTypeName.ts'
import { isRootModuleFile, toModuleFilePath, toModuleName } from '@/src/toModuleName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

Deno.test('RsName writes a type in upper camel case, with an acronym as one word', () => {
  assertEquals(new RsName('petId').toPascal(), 'PetId')
  assertEquals(new RsName('api_url').toPascal(), 'ApiUrl')
  assertEquals(new RsName('HTTPServer').toPascal(), 'HttpServer')
  assertEquals(new RsName('X-Request-ID').toPascal(), 'XRequestId')
})

Deno.test('RsName writes a field in snake case', () => {
  assertEquals(new RsName('petId').toSnake(), 'pet_id')
  assertEquals(new RsName('HTTPServer').toSnake(), 'http_server')
  assertEquals(new RsName('shipping-address').toSnake(), 'shipping_address')
  // A digit is a part of its word.
  assertEquals(new RsName('line1').toSnake(), 'line1')
  assertEquals(new RsName('OAuth2Client').toSnake(), 'o_auth2_client')
  assertEquals(new RsName('SHA256Sum').toPascal(), 'Sha256Sum')
})

Deno.test('RsName gives a valid name for any text', () => {
  assertEquals(new RsName('2fa').toPascal(), 'X2fa')
  // The trap: a leading underscore says that a name is not read, and a public field with one gets a warning.
  assertEquals(new RsName('2fa').toSnake(), 'x2fa')
  assertEquals(new RsName('2nd line').toSnake(), 'x2nd_line')
  assertEquals(new RsName('+1').toPascal(), 'X1')
  assertEquals(new RsName('+1').toSnake(), 'x1')
  assertEquals(new RsName('').toPascal(), 'X')
  // The trap: `_` alone is not a name that code can read.
  assertEquals(new RsName('').toSnake(), 'x')
  assertEquals(new RsName('_').toSnake(), 'x')
  // A script with no capitals is a name as it is.
  assertEquals(new RsName('名前').toPascal(), '名前')
  assertEquals(new RsName('名前').toSnake(), '名前')
})

Deno.test('RsName gives a keyword a trailing underscore', () => {
  assertEquals(new RsName('type').toSnake(), 'type_')
  assertEquals(new RsName('Match').toSnake(), 'match_')
  assertEquals(new RsName('self').toSnake(), 'self_')
  assertEquals(new RsName('gen').toSnake(), 'gen_')
  assertEquals(new RsName('self').toPascal(), 'Self_')
  assertEquals(new RsName('Type').toPascal(), 'Type')
})

Deno.test('RsName keeps a type apart from the names that Rust code reads with no path', () => {
  assertEquals(new RsName('Result').toPascal(), 'Result_')
  assertEquals(new RsName('option').toPascal(), 'Option_')
  assertEquals(new RsName('hash_map').toPascal(), 'HashMap_')
  // The trap: only the whole name is reserved.
  assertEquals(new RsName('ResultPage').toPascal(), 'ResultPage')
  // A variant is read after the name of its enum.
  assertEquals(new RsName('string').toVariant(), 'String')
  assertEquals(new RsName('self').toVariant(), 'Self_')
})

Deno.test('RsName gives a module a plain name, and no module is named mod', () => {
  assertEquals(new RsName('PetStatus').toModuleName(), 'pet_status')
  assertEquals(new RsName('Type').toModuleName(), 'type_')
  assertEquals(new RsName('Mod').toModuleName(), 'mod_')
  assertEquals(new RsName('').toModuleName(), 'x')
})

Deno.test('RsName keeps a module apart from its type in a script with no case', () => {
  // The trap: `pub mod 参数;` and `pub use 参数::参数;` in one file do not compile.
  assertEquals(new RsName('参数不正确').toPascal(), '参数不正确')
  assertEquals(new RsName('参数不正确').toModuleName(), '参数不正确_mod')
})

Deno.test('RsNameScope gives the second claim of a name a number', () => {
  const scope = new RsNameScope(['additional_properties'])

  assertEquals(scope.claim('user_id'), 'user_id')
  assertEquals(scope.claim('user_id'), 'user_id2')
  assertEquals(scope.claim('user_id'), 'user_id3')
  assertEquals(scope.claim('additional_properties'), 'additional_properties2')
})

Deno.test('RsNameScope gives a key the name of its first claim', () => {
  const scope = new RsNameScope()

  assertEquals(scope.claimFor('#/a', 'ShipTo'), 'ShipTo')
  assertEquals(scope.claimFor('#/b', 'ShipTo'), 'ShipTo2')
  assertEquals(scope.claimFor('#/a', 'ShipTo'), 'ShipTo')
})

Deno.test('toStringLiteral writes the escapes of Rust, and not those of JSON', () => {
  assertEquals(toStringLiteral('a"b\\c\n'), String.raw`"a\"b\\c\n"`)
  // The trap: JSON writes a backspace as `\b`, which Rust refuses.
  assertEquals(toStringLiteral('a\bb'), String.raw`"a\u{8}b"`)
  assertEquals(toStringLiteral('a b'), String.raw`"a\u{2028}b"`)
  assertEquals(toStringLiteral('a﻿b'), String.raw`"a\u{feff}b"`)
})

Deno.test('toStringLiteral keeps a character outside the first plane, and replaces half of a pair', () => {
  assertEquals(toStringLiteral('\u{1F600}'), '"\u{1F600}"')
  assertEquals(toStringLiteral('a\uD83Db'), '"a�b"')
})

Deno.test('toModuleName reads the module from the name of the file up to its first dot', () => {
  assertEquals(toModuleName('@/models/order.rs'), 'order')
  assertEquals(toModuleName('@/models/order.generated.rs'), 'order')
  assertEquals(toModuleFilePath('@/models/order.rs'), '@/models/mod.rs')
  assertEquals(toModuleFilePath('@/order.rs'), '@/mod.rs')
})

Deno.test('toInlineTypeName names an inline schema from its place in the document', () => {
  const toName = (pointer: string) => toInlineTypeName(StackTrail.fromString(pointer))

  assertEquals(toName('components:schemas:Order:properties:shipTo'), 'OrderShipTo')
  assertEquals(toName('components:schemas:Order:properties:lines:items'), 'OrderLinesItem')
  // A key is never read as a keyword.
  assertEquals(toName('components:schemas:Order:properties:items'), 'OrderItems')
  assertEquals(toName('components:schemas:Order:properties:_'), 'OrderU95')
  // A union has the name of its place, and a member adds a word and its number.
  assertEquals(toName('components:schemas:Reading:properties:value:anyOf'), 'ReadingValue')
  assertEquals(toName('components:schemas:Reading:properties:value:anyOf:3'), 'ReadingValueVariant3')
  // The trap: member 1 of parameter 1 is not parameter 11.
  assertEquals(toName('paths:/pets:get:parameters:1:schema:anyOf:1'), 'PetsGetParameters1Variant1')
  assertEquals(toName('paths:/pets:get:parameters:11:schema:anyOf'), 'PetsGetParameters11')
})

Deno.test('each identifier kind renders the head of its declaration', () => {
  assertEquals(`${createStruct('Pet')}`, 'pub struct Pet ')
  assertEquals(`${createEnum('Status')}`, 'pub enum Status ')
  assertEquals(`${createAlias('Tags')}`, 'pub type Tags = ')
  assertEquals(`${createConst('LIMIT', { typeName: 'u32' })}`, 'pub const LIMIT: u32 = ')
  assertEquals(`${createFunction('list_pets')}`, 'pub fn list_pets')
  assertEquals(`${createAsyncFunction('list_pets')}`, 'pub async fn list_pets')
  // The trap: a block has no name, and writes the type it gives methods to.
  assertEquals(`${createImpl('Methods', { typeName: 'client::Client' })}`, 'impl client::Client ')
})

Deno.test('a name that is not exported has no pub', () => {
  assertEquals(`${new RsIdentifier({ name: 'Pet', type: 'struct', exported: false })}`, 'struct Pet ')
})

Deno.test('a constant with no type and a kind of another language stop the run', () => {
  assertThrows(() => new RsIdentifier({ name: 'LIMIT', type: 'const' }), Error, 'has no type')
  assertThrows(() => toRsEntityType('interface'), Error, 'Unknown Rust entity type')
})

Deno.test('RsImport renders a crate path as it is, and a file of the project from its parent', () => {
  assertEquals(
    `${new RsImport({ module: 'serde', names: ['Serialize', 'Deserialize', 'Serialize'] })}`,
    'use serde::{Deserialize, Serialize};'
  )
  assertEquals(
    `${new RsImport({ module: '@/models/order.generated.rs', names: ['Order'], from: '@/models/pet.rs' })}`,
    'use super::order::Order;'
  )
  assertEquals(new RsImport({ module: 'std::collections', names: [] }).group, 'standard')
  assertEquals(new RsImport({ module: 'serde_json', names: [] }).group, 'external')
  assertEquals(new RsImport({ module: '@/order.rs', names: [] }).group, 'project')
})

Deno.test('RsFile merges the names of one module into one use', () => {
  const file = new RsFile({ path: '@/models/order.rs' })

  file.addImports([new RsImport({ module: 'serde', names: ['Serialize'] })])
  file.addImports([new RsImport({ module: 'serde', names: ['Deserialize'] })])

  assertEquals(
    `${file}`,
    '// @generated by Skmtc. Do not edit.\n\nuse serde::{Deserialize, Serialize};\n'
  )
})

Deno.test('RsModulePath goes up to the folder that holds both files, and then down', () => {
  const toPath = (from: string, to: string) => `${new RsModulePath({ from, to })}`

  assertEquals(toPath('@/types/order.rs', '@/types/pet.rs'), 'super::pet')
  assertEquals(toPath('@/operations.rs', '@/types/pet.rs'), 'super::types::pet')
  assertEquals(toPath('@/types/pet.rs', '@/client.rs'), 'super::super::client')
  // The `mod.rs` of a folder is the folder.
  assertEquals(toPath('@/operations.rs', '@/mod.rs'), 'super')
  assertEquals(toPath('@/operations.rs', '@/types/mod.rs'), 'super::types')
})

Deno.test('RsFile writes a definition in another folder from the folder that holds both', () => {
  const file = new RsFile({ path: '@/operations.rs' })

  file.addImports([new RsImport({ module: '@/types/address.rs', names: ['Address'] })])
  file.addImports([new RsImport({ module: '@/mod.rs', names: ['client'] })])

  assertEquals(
    `${file}`,
    `// @generated by Skmtc. Do not edit.

use super::client;
use super::types::address::Address;
`
  )
})

Deno.test('a folder is a module that the folder above declares', () => {
  const file = new RsFile({ path: '@/mod.rs' })

  file.addReExports([new RsModule({ path: '@/types/mod.rs', names: [] })])

  assertEquals(`${file}`, '// @generated by Skmtc. Do not edit.\n\npub mod types;\n')
  assertEquals(toModuleFilePath('@/types/mod.rs'), '@/mod.rs')
  assertEquals(isRootModuleFile('@/mod.rs'), true)
  assertEquals(isRootModuleFile('@/types/mod.rs'), false)
})

Deno.test('RsFile declares a module with no public name, and makes no name public from it', () => {
  const file = new RsFile({ path: '@/models/mod.rs' })

  file.addReExports([new RsModule({ path: '@/models/order.rs', names: [] })])
  file.addReExports([new RsModule({ path: '@/models/address.rs', names: ['Address'] })])
  file.addReExports([new RsModule({ path: '@/models/address.rs', names: ['Street'] })])

  assertEquals(
    `${file}`,
    `// @generated by Skmtc. Do not edit.

pub mod address;
pub mod order;

pub use address::{Address, Street};
`
  )
})
