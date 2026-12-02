import { assertEquals, assertThrows } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { JavaFile } from '@/src/JavaFile.ts'
import { JavaIdentifier } from '@/src/JavaIdentifier.ts'
import { JavaImport } from '@/src/JavaImport.ts'
import { java } from '@/src/JavaLang.ts'
import { JavaName } from '@/src/JavaName.ts'
import { JavaNameScope } from '@/src/JavaNameScope.ts'
import {
  createClass,
  createEnum,
  createInterface,
  createRecord,
  toJavaEntityType
} from '@/src/createIdentifier.ts'
import { toInlineTypeName } from '@/src/toInlineTypeName.ts'
import { toPackageName } from '@/src/toPackageName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

Deno.test('JavaName writes the three forms of a name', () => {
  assertEquals(new JavaName('pet_id').toTypeName(), 'PetId')
  assertEquals(new JavaName('pet_id').toMemberName(), 'petId')
  assertEquals(new JavaName('pet_id').toConstantName(), 'PET_ID')
  assertEquals(new JavaName('X-Request-Id').toMemberName(), 'xRequestId')
  assertEquals(new JavaName('in progress').toConstantName(), 'IN_PROGRESS')
})

Deno.test('JavaName keeps the capitals that the document gave a word', () => {
  assertEquals(new JavaName('HTTPServer').toTypeName(), 'HTTPServer')
  assertEquals(new JavaName('userDTO').toTypeName(), 'UserDTO')
  assertEquals(new JavaName('HTTPServer').toMemberName(), 'httpServer')
  assertEquals(new JavaName('ID').toMemberName(), 'id')
  assertEquals(new JavaName('HTTPServer').toConstantName(), 'HTTP_SERVER')
})

Deno.test('JavaName gives a valid name for any text', () => {
  assertEquals(new JavaName('2fa').toTypeName(), '_2Fa')
  assertEquals(new JavaName('2fa').toMemberName(), '_2Fa')
  assertEquals(new JavaName('+1').toConstantName(), '_1')
  assertEquals(new JavaName('').toTypeName(), 'X')
  // The trap: `_` alone is a reserved word of Java.
  assertEquals(new JavaName('_').toMemberName(), 'x')
  assertEquals(new JavaName('-').toConstantName(), 'X')
  assertEquals(new JavaName('名前').toTypeName(), '名前')
})

Deno.test('JavaName keeps a member from being a reserved word or a method of Object', () => {
  assertEquals(new JavaName('class').toMemberName(), 'class_')
  assertEquals(new JavaName('true').toMemberName(), 'true_')
  // Java refuses a record component of this name.
  assertEquals(new JavaName('hash_code').toMemberName(), 'hashCode_')
  assertEquals(new JavaName('to-string').toMemberName(), 'toString_')
  // A type has a capital first, so it is never a reserved word.
  assertEquals(new JavaName('class').toTypeName(), 'Class')
  assertEquals(new JavaName('record').toMemberName(), 'record')
})

Deno.test('JavaNameScope gives the second claim of a name a number', () => {
  const names = new JavaNameScope(['value'])

  assertEquals(names.claim('userId'), 'userId')
  assertEquals(names.claim('userId'), 'userId2')
  assertEquals(names.claim('userId'), 'userId3')
  assertEquals(names.claim('value'), 'value2')
})

Deno.test('toStringLiteral writes a string that Java reads back as the same string', () => {
  assertEquals(toStringLiteral('a "b"\n\\'), '"a \\"b\\"\\n\\\\"')
  // The text `A` stays six characters: the backslash is doubled.
  assertEquals(toStringLiteral('\\u0041'), '"\\\\u0041"')
  assertEquals(toStringLiteral('﻿'), '"\\ufeff"')
  assertEquals(toStringLiteral('\uD800'), '"�"')
})

Deno.test('toPackageName reads the folders below the source root', () => {
  assertEquals(
    toPackageName('@/Order.java', { basePath: './src/main/java/com/acme/orders' }),
    'com.acme.orders'
  )
  assertEquals(
    toPackageName('@/models/Order.java', { basePath: './src/main/java/com/acme' }),
    'com.acme.models'
  )
})

Deno.test('toPackageName takes the last folder when no folder is the source root', () => {
  assertEquals(toPackageName('@/Order.java', { basePath: './generated/orders' }), 'orders')
  assertEquals(toPackageName('@/models/Order.java', { basePath: './generated' }), 'models')
})

Deno.test('toPackageName gives a name that Java can use for any folder', () => {
  assertEquals(toPackageName('@/Order.java', { basePath: './Pet-Store' }), 'pet_store')
  assertEquals(toPackageName('@/Order.java', { basePath: './src/main/java/int/2go' }), '_int._2go')
  assertEquals(toPackageName('@/Order.java', undefined), 'api')
  assertEquals(toPackageName('@/Order.java', { basePath: './src/main/java' }), 'api')
})

Deno.test('toInlineTypeName names an inline schema from its place in the document', () => {
  const toName = (...frames: string[]) => toInlineTypeName(new StackTrail(frames))

  assertEquals(toName('components', 'schemas', 'Order', 'properties', 'shipTo'), 'OrderShipTo')
  assertEquals(
    toName('components', 'schemas', 'Order', 'properties', 'lines', 'items'),
    'OrderLinesItem'
  )
})

Deno.test('each identifier kind renders the head of its declaration', () => {
  assertEquals(`${createRecord('Order')}`, 'public record Order')
  assertEquals(`${createEnum('OrderStatus')}`, 'public enum OrderStatus ')
  assertEquals(`${createClass('Client')}`, 'public class Client ')
  assertEquals(`${createInterface('PetsService')}`, 'public interface PetsService ')
})

Deno.test('an identifier that is not exported has no public', () => {
  assertEquals(
    `${new JavaIdentifier({ name: 'Order', type: 'record', exported: false })}`,
    'record Order'
  )
})

Deno.test('the Lang refuses an identifier kind of another language', () => {
  assertEquals(toJavaEntityType('enum'), 'enum')
  assertThrows(() => java.toIdentifier({ name: 'Pet', type: 'variable' }), Error, 'Unknown Java entity type')
})

Deno.test('a name is one definition in a folder', () => {
  assertEquals(java.toNameScope?.({ path: '@/models/Order.java' }), '@/models')
})

Deno.test('JavaFile renders the package, and the imports sorted', () => {
  const file = new JavaFile({ path: '@/Order.java', settings: { basePath: './orders' } })

  file.addImports([
    new JavaImport({ name: 'java.util.List' }),
    new JavaImport({ name: 'com.fasterxml.jackson.annotation.JsonProperty' }),
    new JavaImport({ name: 'java.util.List' })
  ])

  assertEquals(
    `${file}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package orders;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
`
  )
})

Deno.test('JavaFile imports a definition of another package, and none of its own', () => {
  const file = new JavaFile({
    path: '@/models/Order.java',
    settings: { basePath: './src/main/java/com/acme' }
  })

  file.addImports([
    new JavaImport({ name: 'Address', path: '@/models/Address.java' }),
    new JavaImport({ name: 'OrderStatus', path: '@/enums/OrderStatus.java' })
  ])

  assertEquals(
    `${file}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package com.acme.models;

import com.acme.enums.OrderStatus;
`
  )
})

Deno.test('JavaFile has no re-export', () => {
  const file = new JavaFile({ path: '@/Order.java', settings: undefined })

  file.addReExports([])

  assertThrows(() => file.addReExports([new JavaImport({ name: 'java.util.List' })]), Error, 'Java has none')
})
