import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { nothing, Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'
import { assertEquals, assertThrows } from '@std/assert'
import { JavaFile } from '@/src/JavaFile.ts'
import { JavaIdentifier } from '@/src/JavaIdentifier.ts'
import { JavaImport } from '@/src/JavaImport.ts'
import { java } from '@/src/JavaLang.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaNameScope } from '@/src/JavaNameScope.ts'
import { JavaPackage } from '@/src/JavaPackage.ts'
import { JavaStringLiteral } from '@/src/JavaStringLiteral.ts'
import { createMethod, createType } from '@/src/createIdentifier.ts'

Deno.test('JavaName writes the three forms of a name', () => {
  const name = new JavaName('pet_id')

  assertEquals(name.toTypeName(), 'PetId')
  assertEquals(name.toMemberName(), 'petId')
  assertEquals(name.toConstantName(), 'PET_ID')
})

Deno.test('JavaName keeps the capitals that the document gave a word', () => {
  const name = new JavaName('HTTPServer')

  assertEquals(name.toTypeName(), 'HTTPServer')
  assertEquals(name.toMemberName(), 'httpServer')
  assertEquals(name.toConstantName(), 'HTTP_SERVER')
})

Deno.test('JavaName gives a valid name for any text', () => {
  assertEquals(new JavaName('2fa').toTypeName(), '_2fa')
  assertEquals(new JavaName('2fa').toMemberName(), '_2fa')
  assertEquals(new JavaName('+1').toConstantName(), '_1')
  assertEquals(new JavaName('').toTypeName(), 'X')
  assertEquals(new JavaName('--').toMemberName(), 'x')
  assertEquals(new JavaName('').toConstantName(), 'X')
})

Deno.test('JavaName keeps the letters after a digit in the word of the digit', () => {
  assertEquals(new JavaName('2nd line').toMemberName(), '_2ndLine')
  assertEquals(new JavaName('2nd line').toTypeName(), '_2ndLine')
  assertEquals(new JavaName('3d_model').toMemberName(), '_3dModel')
  assertEquals(new JavaName('3d_model').toConstantName(), '_3D_MODEL')
  // A capital after a digit starts a word, as it does after a letter.
  assertEquals(new JavaName('oauth2Token').toMemberName(), 'oauth2Token')
  assertEquals(new JavaName('sha256sum').toTypeName(), 'Sha256sum')
})

Deno.test('JavaName keeps a member from being a reserved word or a method of Object', () => {
  assertEquals(new JavaName('class').toMemberName(), 'class_')
  assertEquals(new JavaName('hash-code').toMemberName(), 'hashCode_')
  // A type and a constant have capitals, which no reserved word has.
  assertEquals(new JavaName('class').toTypeName(), 'Class')
  assertEquals(new JavaName('class').toConstantName(), 'CLASS')
})

Deno.test('JavaName of several texts has the words of each', () => {
  assertEquals(new JavaName('Order', 'ship_to').toTypeName(), 'OrderShipTo')
  assertEquals(new JavaName('OrderShipTo', 'Item').toTypeName(), 'OrderShipToItem')
  assertEquals(new JavaName('getApiPets', 'X-Sort').toTypeName(), 'GetApiPetsXSort')
  // The trap: a text with no word adds nothing, and does not make the name `X`.
  assertEquals(new JavaName('Order', '--').toTypeName(), 'Order')
})

Deno.test('JavaNameScope gives the second claim of a name a number', () => {
  const names = new JavaNameScope(['body'])

  assertEquals(names.claim('userId'), 'userId')
  assertEquals(names.claim('userId'), 'userId2')
  assertEquals(names.claim('userId'), 'userId3')
  assertEquals(names.claim('body'), 'body2')
})

Deno.test('JavaStringLiteral writes a string that Java reads back as the same string', () => {
  assertEquals(`${new JavaStringLiteral('a "b"')}`, '"a \\"b\\""')
  assertEquals(`${new JavaStringLiteral('back\\slash')}`, '"back\\\\slash"')
  assertEquals(`${new JavaStringLiteral('line\nbreak')}`, '"line\\nbreak"')
  // A byte order mark is written as its escape: tools remove the character from a file.
  assertEquals(`${new JavaStringLiteral(`${String.fromCharCode(0xfeff)}x`)}`, '"\\ufeffx"')
  // Half of a surrogate pair is not a character.
  assertEquals(`${new JavaStringLiteral(String.fromCharCode(0xd800))}`, '"�"')
})

Deno.test('JavaPackage reads the folders below the source root', () => {
  const settings = { ...fillers.RunSettings, basePath: './src/main/java/com/acme' }

  assertEquals(`${new JavaPackage({ path: '@/Order.java', settings })}`, 'com.acme')
  assertEquals(`${new JavaPackage({ path: '@/models/Order.java', settings })}`, 'com.acme.models')
  // The last folder named `java` is the source root.
  assertEquals(
    `${new JavaPackage({ path: '@/Order.java', settings: { ...fillers.RunSettings, basePath: './java/src/main/java/shop' } })}`,
    'shop'
  )
})

Deno.test('JavaPackage takes the last folder when no folder is the source root', () => {
  assertEquals(`${new JavaPackage({ path: '@/Order.java', settings: { ...fillers.RunSettings, basePath: './orders' } })}`, 'orders')
  assertEquals(`${new JavaPackage({ path: '@/a/b/Order.java', settings: { ...fillers.RunSettings, basePath: './orders' } })}`, 'b')
})

Deno.test('JavaPackage gives a name that Java can use for any folder', () => {
  const toPackage = (basePath: string) => `${new JavaPackage({ path: '@/Order.java', settings: { ...fillers.RunSettings, basePath } })}`

  assertEquals(toPackage('./My-Orders'), 'my_orders')
  assertEquals(toPackage('./class'), '_class')
  assertEquals(toPackage('./2fa'), '_2fa')
  assertEquals(toPackage('.'), 'api')
  assertEquals(`${new JavaPackage({ path: '@/Order.java', settings: fillers.RunSettings })}`, 'api')
})

Deno.test('an identifier renders its name, and has the kind that says where it goes', () => {
  assertEquals(`${createType('Order')}`, 'Order')
  assertEquals(createType('Order').type, 'type')
  assertEquals(createMethod('getPet').type, 'method')
})

Deno.test('the Lang refuses an identifier kind of another language', () => {
  assertThrows(() => java.toIdentifier({ name: 'x', type: 'variable' }), Error, 'Unknown Java entity type')
  assertEquals(java.toIdentifier({ name: 'Order', type: 'type' }) instanceof JavaIdentifier, true)
})

Deno.test('a name is one definition in a folder', () => {
  assertEquals(java.toNameScope?.({ path: '@/models/Order.java' }), '@/models')
})

Deno.test('JavaFile renders the package, and the imports sorted', () => {
  const file = new JavaFile({ path: normalizeWorkspacePath('@/Order.java'), settings: { ...fillers.RunSettings, basePath: './src/main/java/com/acme' } })

  file.addImports([
    new JavaImport({ name: 'java.util.List', path: nothing }),
    new JavaImport({ name: 'com.fasterxml.jackson.annotation.JsonProperty', path: nothing }),
    new JavaImport({ name: 'java.util.List', path: nothing })
  ])

  assertEquals(
    `${file}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
`
  )
})

Deno.test('JavaFile imports a definition of another package, and none of its own or of java.lang', () => {
  const file = new JavaFile({
    path: normalizeWorkspacePath('@/models/Order.java'),
    settings: { ...fillers.RunSettings, basePath: './src/main/java/com/acme' }
  })

  file.addImports([
    // The form that the engine registers for a definition in another file.
    new JavaImport({ name: 'OrderStatus', path: new Present('@/enums/OrderStatus.java') }),
    new JavaImport({ name: 'Address', path: new Present('@/models/Address.java') }),
    new JavaImport({ name: 'java.lang.String', path: nothing }),
    // The trap: a package below `java.lang` is not `java.lang`.
    new JavaImport({ name: 'java.lang.reflect.Type', path: nothing })
  ])

  assertEquals(
    `${file}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme.models;

import com.acme.enums.OrderStatus;
import java.lang.reflect.Type;
`
  )
})

Deno.test('JavaFile renders the notice when no custom content is set', () => {
  const file = new JavaFile({ path: normalizeWorkspacePath('@/Order.java'), settings: fillers.RunSettings })

  assertEquals(`${file}`, '// Code generated by Skmtc. DO NOT EDIT.\n\npackage api;\n')
})

Deno.test('JavaFile renders custom content in place of the notice', () => {
  const file = new JavaFile({ path: normalizeWorkspacePath('@/Order.java'), settings: fillers.RunSettings })

  file.custom = new Present('// Hand-made.')

  assertEquals(`${file}`, '// Hand-made.\n\npackage api;\n')
})

Deno.test('JavaFile has no re-export', () => {
  const file = new JavaFile({ path: normalizeWorkspacePath('@/Order.java'), settings: fillers.RunSettings })

  file.addReExports([])

  // An import stands for a re-export here: the file reads only how many there are.
  assertThrows(
    () => file.addReExports([new JavaImport({ name: 'java.util.List', path: nothing })]),
    Error,
    'Java has none'
  )
})
