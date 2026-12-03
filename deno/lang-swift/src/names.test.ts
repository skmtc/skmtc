import { assertEquals, assertThrows } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { SwiftFile } from '@/src/SwiftFile.ts'
import { SwiftIdentifier } from '@/src/SwiftIdentifier.ts'
import { SwiftImport } from '@/src/SwiftImport.ts'
import { swift } from '@/src/SwiftLang.ts'
import { SwiftName } from '@/src/SwiftName.ts'
import { SwiftNameScope } from '@/src/SwiftNameScope.ts'
import {
  createClass,
  createEnum,
  createFunction,
  createProtocol,
  createStruct,
  createTypealias,
  toSwiftEntityType
} from '@/src/createIdentifier.ts'
import { toInlineTypeName } from '@/src/toInlineTypeName.ts'
import { SwiftStringLiteral } from '@/src/SwiftStringLiteral.ts'

const toStringLiteral = (value: string): string => `${new SwiftStringLiteral(value)}`

Deno.test('SwiftName writes a type in upper camel case and a member in lower camel case', () => {
  assertEquals(new SwiftName('order_item').toType(), 'OrderItem')
  assertEquals(new SwiftName('order-item').toMember(), 'orderItem')
  assertEquals(new SwiftName('X-Request-Id').toMember(), 'xRequestId')
  assertEquals(new SwiftName('IN_PROGRESS').toMember(), 'inProgress')
  assertEquals(new SwiftName('URLPath').toMember(), 'urlPath')
  assertEquals(new SwiftName('APIKey').toType(), 'ApiKey')
})

Deno.test('SwiftName gives a valid name for any text', () => {
  assertEquals(new SwiftName('2fa').toType(), '_2fa')
  assertEquals(new SwiftName('2fa').toMember(), '_2fa')
  // The small letters after a digit are a part of its word.
  assertEquals(new SwiftName('2nd line').toMember(), '_2ndLine')
  assertEquals(new SwiftName('1st').toMember(), '_1st')
  assertEquals(new SwiftName('api2_url').toMember(), 'api2Url')
  assertEquals(new SwiftName('sha256Hash').toMember(), 'sha256Hash')
  assertEquals(new SwiftName('+1').toMember(), '_1')
  assertEquals(new SwiftName('').toType(), 'Value')
  assertEquals(new SwiftName('').toMember(), 'value')
  // The trap: `_` alone is the name that Swift reads as "no name".
  assertEquals(new SwiftName('_').toMember(), 'value')
  assertEquals(new SwiftName('名前').toType(), '名前')
})

Deno.test('SwiftName writes a keyword in backticks', () => {
  assertEquals(new SwiftName('class').toMember(), '`class`')
  assertEquals(new SwiftName('default').toMember(), '`default`')
  assertEquals(new SwiftName('init').toMember(), '`init`')
  // A word that Swift reads as a keyword in some places only needs none.
  assertEquals(new SwiftName('type').toMember(), 'type')
  assertEquals(new SwiftName('Class').toType(), 'Class')
})

Deno.test('SwiftName gives a name that no member and no type can have a trailing underscore', () => {
  // The trap: a parameter named `self` hides the instance in an initializer.
  assertEquals(new SwiftName('self').toMember(), 'self_')
  assertEquals(new SwiftName('hash_value').toMember(), 'hashValue_')
  // The trap: every type has the members `Type` and `Protocol`.
  assertEquals(new SwiftName('type').toType(), 'Type_')
  assertEquals(new SwiftName('protocol').toType(), 'Protocol_')
  assertEquals(new SwiftName('any').toType(), 'Any_')
})

Deno.test('SwiftNameScope gives the second claim of a name a number', () => {
  const names = new SwiftNameScope(['id'])

  assertEquals(names.claim('userId'), 'userId')
  assertEquals(names.claim('userId'), 'userId2')
  assertEquals(names.claim('userId'), 'userId3')
  assertEquals(names.claim('id'), 'id2')
})

Deno.test('SwiftNameScope takes the backticks from a keyword that gets a number', () => {
  const names = new SwiftNameScope()

  assertEquals(names.claim('`class`'), '`class`')
  // `class2` is not a keyword.
  assertEquals(names.claim('`class`'), 'class2')
})

Deno.test('SwiftStringLiteral writes the escapes that Swift reads', () => {
  assertEquals(toStringLiteral('in "progress"'), '"in \\"progress\\""')
  assertEquals(toStringLiteral('a\\b'), '"a\\\\b"')
  assertEquals(toStringLiteral('a\nb\tc'), '"a\\nb\\tc"')
  // JSON writes these three in a form that Swift refuses.
  assertEquals(toStringLiteral('\u001f'), '"\\u{1f}"')
  assertEquals(toStringLiteral('\b\f'), '"\\u{8}\\u{c}"')
  assertEquals(toStringLiteral('\0'), '"\\u{0}"')
})

Deno.test('SwiftStringLiteral keeps a backslash of the document from an escape of its own', () => {
  // The trap: `\(x)` in a Swift string reads the variable `x`.
  assertEquals(toStringLiteral('\\(x)'), '"\\\\(x)"')
  // The trap: the text `A` is six characters, not the letter A.
  assertEquals(toStringLiteral('\\u0041'), '"\\\\u0041"')
  assertEquals(toStringLiteral('\ud800'), '"�"')
})

Deno.test('each kind of identifier renders the head of its declaration', () => {
  assertEquals(`${createStruct('Pet')}`, 'public struct Pet')
  assertEquals(`${createEnum('PetStatus')}`, 'public enum PetStatus')
  assertEquals(`${createClass('PetsClient')}`, 'public final class PetsClient')
  assertEquals(`${createProtocol('Transport')}`, 'public protocol Transport')
  assertEquals(`${createTypealias('Tags')}`, 'public typealias Tags = ')
  assertEquals(`${createFunction('listPets')}`, 'public func listPets')
})

Deno.test('an identifier that is not exported has no access level', () => {
  assertEquals(
    `${new SwiftIdentifier({ name: 'Pet', type: 'struct', exported: false })}`,
    'struct Pet'
  )
})

Deno.test('the lang makes a Swift identifier, and refuses a kind of another language', () => {
  assertEquals(`${swift.toIdentifier({ name: 'Pet', type: 'enum' })}`, 'public enum Pet')
  assertThrows(() => toSwiftEntityType('interface'), Error, 'Unknown Swift entity type: interface')
})

Deno.test('every file is in one name scope: the module', () => {
  assertEquals(
    swift.toNameScope?.({ path: '@/Pet.swift' }),
    swift.toNameScope?.({ path: '@/Models/Pet.swift' })
  )
})

Deno.test('SwiftFile renders the notice, sorted imports and no import of a project file', () => {
  const file = new SwiftFile({ path: '@/Pet.swift' })

  file.addImports([
    new SwiftImport({ module: 'UIKit' }),
    new SwiftImport({ module: 'Foundation' }),
    new SwiftImport({ module: 'Foundation' }),
    new SwiftImport({ module: '@/Owner.swift' })
  ])

  assertEquals(`${file}`, '// Generated by Skmtc. Do not edit.\n\nimport Foundation\nimport UIKit\n')
})

Deno.test('SwiftFile refuses a re-export', () => {
  const file = new SwiftFile({ path: '@/Pet.swift' })

  file.addReExports([])

  assertThrows(
    () => file.addReExports([{ mergeKey: () => 'a', merge: other => other, toString: () => '' }]),
    Error,
    'Swift has none'
  )
})

Deno.test('toInlineTypeName names an inline schema from its place in the document', () => {
  const words = { item: 'Item', value: 'Value', body: 'Body', response: 'Response' }
  const toName = (frames: string[]) => toInlineTypeName(new StackTrail(frames), words)

  assertEquals(toName(['components', 'schemas', 'Order', 'properties', 'shipTo']), 'OrderShipTo')
  assertEquals(
    toName(['components', 'schemas', 'Order', 'properties', 'lines', 'items']),
    'OrderLinesItem'
  )
  // A key is never read as a keyword.
  assertEquals(toName(['components', 'schemas', 'Order', 'properties', 'items']), 'OrderItems')
  assertEquals(
    toName(['components', 'schemas', 'Order', 'additionalProperties']),
    'OrderValue'
  )
  assertEquals(toName(['components', 'schemas', 'Order', 'properties', '_']), 'OrderU95')
  // A union has the name of its place, and a member has its number too.
  assertEquals(
    toName(['components', 'schemas', 'Order', 'properties', 'payment', 'oneOf']),
    'OrderPayment'
  )
  assertEquals(toName(['components', 'schemas', 'Answer', 'anyOf', '3']), 'Answer3')
})

Deno.test('toInlineTypeName takes the words of a name from the generator', () => {
  const words = { item: 'Element', value: 'Entry', body: 'Payload', response: 'Result' }
  const toName = (frames: string[]) => toInlineTypeName(new StackTrail(frames), words)

  assertEquals(
    toName(['components', 'schemas', 'Order', 'properties', 'lines', 'items']),
    'OrderLinesElement'
  )
  assertEquals(toName(['components', 'schemas', 'Order', 'additionalProperties']), 'OrderEntry')
  assertEquals(
    toName(['paths', '/pets', 'post', 'requestBody', 'content', 'application/json', 'schema']),
    'PetsPostPayload'
  )
  assertEquals(
    toName(['paths', '/pets', 'get', 'responses', '200', 'content', 'application/json', 'schema']),
    'PetsGetResult200'
  )
})
