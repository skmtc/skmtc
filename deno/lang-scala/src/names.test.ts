import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'
import { assertEquals, assertThrows } from '@std/assert'
import { ScalaFile } from '@/src/ScalaFile.ts'
import { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'
import { ScalaImport } from '@/src/ScalaImport.ts'
import { ScalaName } from '@/src/ScalaName.ts'
import { ScalaNameScope } from '@/src/ScalaNameScope.ts'
import {
  createCaseClass,
  createClass,
  createDef,
  createEnum,
  createTrait,
  createType,
  toScalaEntityType,
} from '@/src/createIdentifier.ts'
import { toPackageName } from '@/src/toPackageName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

Deno.test('ScalaName writes a type in upper camel case and a term in lower camel case', () => {
  assertEquals(new ScalaName('pet_id').toType(), 'PetId')
  assertEquals(new ScalaName('HTTPServer').toType(), 'HttpServer')
  assertEquals(new ScalaName('X-Request-Id').toType(), 'XRequestId')
  assertEquals(new ScalaName('pet_id').toTerm(), 'petId')
  assertEquals(new ScalaName('ID').toTerm(), 'id')
  assertEquals(new ScalaName('URLPath').toTerm(), 'urlPath')
})

Deno.test('ScalaName gives a valid name for any text', () => {
  assertEquals(new ScalaName('2fa').toType(), 'X2fa')
  assertEquals(new ScalaName('2fa').toTerm(), '`2fa`')
  assertEquals(new ScalaName('+1').toType(), 'X1')
  assertEquals(new ScalaName('+1').toTerm(), '`1`')
  assertEquals(new ScalaName('').toType(), 'X')
  assertEquals(new ScalaName('_').toTerm(), 'x')
  // A script with no capitals has no upper camel case of its own.
  assertEquals(new ScalaName('名前').toType(), 'X名前')
  assertEquals(new ScalaName('名前').toTerm(), '名前')
})

Deno.test('ScalaName keeps the lower-case letters after a digit in the word of the digit', () => {
  // The trap: `2nd` as the two words `2` and `nd` gives `2Nd`.
  assertEquals(new ScalaName('2nd line').toTerm(), '`2ndLine`')
  assertEquals(new ScalaName('2nd line').toType(), 'X2ndLine')
  assertEquals(new ScalaName('v2beta').toTerm(), 'v2beta')
  assertEquals(new ScalaName('oauth2Token').toTerm(), 'oauth2Token')
  assertEquals(new ScalaName('Int32Integer').toType(), 'Int32Integer')
  assertEquals(new ScalaName('address_line_2').toTerm(), 'addressLine2')
})

Deno.test('ScalaName writes a keyword in backticks, and leaves a soft keyword as it is', () => {
  assertEquals(new ScalaName('type').toTerm(), '`type`')
  assertEquals(new ScalaName('given').toTerm(), '`given`')
  assertEquals(new ScalaName('Type').toType(), 'Type')
  assertEquals(new ScalaName('end').toTerm(), 'end')
  assertEquals(new ScalaName('open').toTerm(), 'open')
})

Deno.test('ScalaName keeps a field from the name of a member of every case class', () => {
  // The trap: `case class Job(notify: Boolean)` does not compile, in backticks too.
  assertEquals(new ScalaName('notify').toTerm(), 'notifyValue')
  assertEquals(new ScalaName('hash_code').toTerm(), 'hashCodeValue')
  assertEquals(new ScalaName('copy').toTerm(), 'copy')
})

Deno.test('ScalaNameScope gives the second claim of a name a number', () => {
  const names = new ScalaNameScope(['cursor'])

  assertEquals(names.claim('userId'), 'userId')
  assertEquals(names.claim('userId'), 'userId2')
  assertEquals(names.claim('userId'), 'userId3')
  assertEquals(names.claim('cursor'), 'cursor2')
  // The number is inside the backticks.
  assertEquals(names.claim('`type`'), '`type`')
  assertEquals(names.claim('`type`'), '`type2`')
})

Deno.test('toStringLiteral writes a string that Scala reads as the same text', () => {
  assertEquals(toStringLiteral('a "b" \\ c\n'), '"a \\"b\\" \\\\ c\\n"')
  // Scala reads `$` as text in a literal that is not interpolated.
  assertEquals(toStringLiteral('$name'), '"$name"')
  assertEquals(toStringLiteral(String.fromCharCode(0x2028)), '"\\u2028"')
  assertEquals(toStringLiteral(String.fromCharCode(0xfeff)), '"\\ufeff"')
  assertEquals(toStringLiteral(String.fromCharCode(0xd800)), '"\\ud800"')
})

Deno.test('toPackageName starts below the root of the Scala sources', () => {
  const settings = { ...fillers.RunSettings, basePath: './src/main/scala/com/acme/petstore' }

  assertEquals(toPackageName('@/Pet.scala', settings), 'com.acme.petstore')
  assertEquals(toPackageName('@/models/Pet.scala', settings), 'com.acme.petstore.models')
  assertEquals(toPackageName('@/Pet.scala', { ...fillers.RunSettings, basePath: './app/src/main/scala-3/acme' }), 'acme')
  // A file at the root of the sources is in no package.
  assertEquals(toPackageName('@/Pet.scala', { ...fillers.RunSettings, basePath: './src/main/scala' }), '')
  assertEquals(toPackageName('@/acme/Pet.scala', { ...fillers.RunSettings, basePath: './src/main/scala' }), 'acme')
})

Deno.test('toPackageName takes the last folder of a basePath with no root of sources', () => {
  assertEquals(toPackageName('@/Pet.scala', { ...fillers.RunSettings, basePath: './sdk/pet-store' }), 'petstore')
  assertEquals(
    toPackageName('@/models/Pet.scala', { ...fillers.RunSettings, basePath: './sdk/pet-store' }),
    'petstore.models',
  )
  assertEquals(toPackageName('@/Pet.scala', fillers.RunSettings), 'api')
  assertEquals(toPackageName('@/models/Pet.scala', fillers.RunSettings), 'api.models')
})

Deno.test('toPackageName writes a part that is not a plain name in backticks', () => {
  assertEquals(toPackageName('@/type/Pet.scala', { ...fillers.RunSettings, basePath: './2024' }), '`2024`.`type`')
  // A folder with no letter and no digit adds no part.
  assertEquals(toPackageName('@/--/Pet.scala', { ...fillers.RunSettings, basePath: './acme' }), 'acme')
})

Deno.test('ScalaIdentifier renders the head of each kind of declaration', () => {
  assertEquals(`${createCaseClass('Pet')}`, 'final case class Pet')
  assertEquals(`${createEnum('PetStatus')}`, 'enum PetStatus')
  assertEquals(`${createType('Tags')}`, 'type Tags = ')
  assertEquals(`${createClass('PetsService')}`, 'final class PetsService')
  assertEquals(`${createTrait('Services')}`, 'trait Services')
  assertEquals(`${createDef('getApiPets')}`, 'def getApiPets')
  assertEquals(
    `${new ScalaIdentifier({ name: 'Pet', type: 'caseClass', exported: false })}`,
    'private final case class Pet',
  )
  assertThrows(() => toScalaEntityType('interface'), Error, 'Unknown Scala entity type: interface')
})

Deno.test('ScalaImport renders one name, a sorted list of names, or the wildcard', () => {
  assertEquals(
    `${new ScalaImport({ module: 'io.circe', names: ['Json'] })}`,
    'import io.circe.Json',
  )
  assertEquals(
    `${new ScalaImport({ module: 'io.circe', names: ['Encoder', 'Decoder', 'Encoder'] })}`,
    'import io.circe.{Decoder, Encoder}',
  )
  // The trap: a wildcard beside a name imports the name twice.
  assertEquals(
    `${new ScalaImport({ module: 'io.circe.syntax', names: ['EncoderOps', '*'] })}`,
    'import io.circe.syntax.*',
  )
})

Deno.test('ScalaFile renders no import of a file of its own package', () => {
  const file = new ScalaFile({ path: normalizeWorkspacePath('@/Pet.scala'), settings: { ...fillers.RunSettings, basePath: './petstore' } })

  file.addImports([
    new ScalaImport({ module: '@/Tag.scala', names: ['Tag'] }),
    new ScalaImport({ module: '@/shared/Money.scala', names: ['Money'] }),
    new ScalaImport({ module: 'java.util', names: ['UUID'] }),
    new ScalaImport({ module: 'io.circe', names: ['Encoder'] }),
    new ScalaImport({ module: 'io.circe', names: ['Decoder'] }),
  ])

  assertEquals(
    `${file}`,
    `// Generated by Skmtc. Do not edit.

package petstore

import io.circe.{Decoder, Encoder}
import java.util.UUID
import petstore.shared.Money
`,
  )
})

Deno.test('ScalaFile renders no package line for a file in no package', () => {
  const file = new ScalaFile({ path: normalizeWorkspacePath('@/Pet.scala'), settings: { ...fillers.RunSettings, basePath: './src/main/scala' } })

  assertEquals(`${file}`, '// Generated by Skmtc. Do not edit.\n')
})

Deno.test('ScalaFile renders custom content in place of the notice', () => {
  const file = new ScalaFile({ path: normalizeWorkspacePath('@/Pet.scala'), settings: { ...fillers.RunSettings, basePath: './petstore' } })

  file.custom = new Present('// Hand-made.')

  assertEquals(`${file}`, '// Hand-made.\n\npackage petstore\n')
})

Deno.test('ScalaFile refuses a re-export', () => {
  const file = new ScalaFile({ path: normalizeWorkspacePath('@/Pet.scala'), settings: fillers.RunSettings })

  assertThrows(
    () => file.addReExports([{ mergeKey: () => 'a', merge: (other) => other, toString: () => '' }]),
    Error,
    'lang-scala writes none',
  )
})
