import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'
import { assertEquals, assertThrows } from '@std/assert'
import { BloodIdentifier } from '@/src/BloodIdentifier.ts'
import { BloodImport } from '@/src/BloodImport.ts'
import { BloodFile } from '@/src/BloodFile.ts'
import { BloodName } from '@/src/BloodName.ts'
import { BloodNameScope } from '@/src/BloodNameScope.ts'
import { BloodStringLiteral } from '@/src/BloodStringLiteral.ts'
import {
  createEnum,
  createFunction,
  createImpl,
  createService,
  createStruct,
  toBloodEntityType
} from '@/src/createIdentifier.ts'
import { toNamespace } from '@/src/toNamespace.ts'

Deno.test('BloodName writes the words of a text in the case of each place', () => {
  assertEquals(new BloodName('red-velvet').toVariant(), 'RedVelvet')
  assertEquals(new BloodName('CakePage').toType(), 'CakePage')
  assertEquals(new BloodName('HTTPServer').toType(), 'HttpServer')
  assertEquals(new BloodName('recipeNotes').toField(), 'recipe_notes')
  assertEquals(new BloodName('X-Request-Id').toParameter(), 'x_request_id')
  assertEquals(new BloodName('CakePage').toFileName(), 'cake_page')
})

Deno.test('BloodName gives a valid name for any text', () => {
  assertEquals(new BloodName('').toField(), 'x')
  assertEquals(new BloodName('').toType(), 'X')
  assertEquals(new BloodName('+1').toVariant(), 'X1')
  assertEquals(new BloodName('2fa').toField(), 'x2_fa')
  // A name in Blood is ASCII.
  assertEquals(new BloodName('café').toField(), 'cafe')
  assertEquals(new BloodName('参').toField(), 'u53c2')
  assertEquals(new BloodName('参考').toType(), 'U53c2U8003')
})

Deno.test('BloodName is shorter than the longest name that Blood reads', () => {
  const text = 'cake'.repeat(80)

  assertEquals(new BloodName(text).toVariant().length < 128, true)
  assertEquals(new BloodName(text).toFileName().length < 128, true)
})

Deno.test('BloodName writes a keyword in the form of its place', () => {
  assertEquals(new BloodName('match').toField(), 'r#match')
  assertEquals(new BloodName('match').toParameter(), 'match_')
  // Blood reads `type` as a name where a name can be.
  assertEquals(new BloodName('type').toField(), 'type')
})

Deno.test('BloodName keeps a type from the names that generated code reads', () => {
  assertEquals(new BloodName('Map').toType(), 'Map_')
  // A type with this name would hide the trait in `@derive(Eq, Show)`.
  assertEquals(new BloodName('show').toType(), 'Show_')
  assertEquals(new BloodName('Self').toVariant(), 'Self_')
  assertEquals(new BloodName('Map').toVariant(), 'Map')
})

Deno.test('BloodName keeps a file from the names that Blood reads as a rule', () => {
  assertEquals(new BloodName('Package').toFileName(), 'package_file')
  assertEquals(new BloodName('CakeTests').toFileName(), 'cake_tests_file')
  assertEquals(new BloodName('Spec').toFileName(), 'spec_file')
  assertEquals(new BloodName('Contests').toFileName(), 'contests')
})

Deno.test('BloodNameScope gives the second claim of a name a number', () => {
  const names = new BloodNameScope(['body'])

  assertEquals(['user_id', 'user_id', 'body'].map(name => names.claim(name)), [
    'user_id',
    'user_id2',
    'body2'
  ])
})

Deno.test('a string literal has no interpolation and no control character', () => {
  assertEquals(`${new BloodStringLiteral('a "b" \\ $c')}`, '"a \\"b\\" \\\\ $$c"')
  assertEquals(`${new BloodStringLiteral('a\nb')}`, '"a\\u{a}b"')
  assertEquals(`${new BloodStringLiteral('café')}`, '"café"')
})

Deno.test('an identifier renders the head of its declaration', () => {
  assertEquals(`${createStruct('Cake')}`, 'pub struct Cake ')
  assertEquals(`${createEnum('Flavor')}`, 'pub enum Flavor ')
  assertEquals(`${createService('CakesApi')}`, 'pub service CakesApi ')
  assertEquals(`${createFunction('get_cake')}`, 'fn get_cake')
  assertEquals(`${createImpl('http.ParamValue', 'Flavor')}`, 'impl http.ParamValue for Flavor ')
})

Deno.test('two types can each implement one trait', () => {
  assertEquals(createImpl('std.Json', 'A').declarationKey(), 'std.Json for A')
  assertEquals(createStruct('A').declarationKey(), 'A')
})

Deno.test('a kind of another language stops the run', () => {
  assertThrows(() => toBloodEntityType('interface'), Error, 'Unknown Blood entity type: interface')
})

Deno.test('the namespace is the folder of the file', () => {
  const settings = { ...fillers.RunSettings, basePath: './cake-shop' }

  assertEquals(toNamespace('@/cake.blood', settings), 'cake_shop')
  assertEquals(toNamespace('@/models/cake.blood', settings), 'models')
  assertEquals(toNamespace('@/cake.blood', fillers.RunSettings), 'api')
  assertEquals(toNamespace('@/std/cake.blood', settings), 'api')
  assertEquals(toNamespace('@/http/cake.blood', settings), 'api')
  assertEquals(toNamespace('@/test/cake.blood', settings), 'api')
})

Deno.test('a file reads its own namespace with no import, and no other folder', () => {
  const file = new BloodFile({ path: normalizeWorkspacePath('@/cake.blood'), settings: fillers.RunSettings })

  file.addImports([new BloodImport('@/flavor.blood')])

  assertEquals(`${file}`, '// Code generated by Skmtc. DO NOT EDIT.\n\nnamespace api\n')

  assertThrows(
    () => file.addImports([new BloodImport('@/other/flavor.blood')]),
    Error,
    'which is in another folder'
  )
})

Deno.test('a file renders custom content in place of the notice', () => {
  const file = new BloodFile({ path: normalizeWorkspacePath('@/cake.blood'), settings: fillers.RunSettings })

  file.custom = new Present('// Written by hand.')

  assertEquals(`${file}`, '// Written by hand.\n\nnamespace api\n')
})

Deno.test('BloodIdentifier keeps its kind', () => {
  assertEquals(new BloodIdentifier({ name: 'A', type: 'enum' }).type, 'enum')
})
