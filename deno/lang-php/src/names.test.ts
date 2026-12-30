import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { nothing, Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'
import { assertEquals, assertThrows } from '@std/assert'
import { PhpFile } from '@/src/PhpFile.ts'
import { PhpImport } from '@/src/PhpImport.ts'
import { PhpName } from '@/src/PhpName.ts'
import { PhpCaseNames, PhpNameScope, PhpVariableNames } from '@/src/PhpNameScope.ts'
import {
  createClass,
  createEnum,
  createInterface,
  createMethod,
  createTrait,
} from '@/src/createIdentifier.ts'
import { php } from '@/src/PhpLang.ts'
import { toNamespace } from '@/src/toNamespace.ts'
import { PhpString } from '@/src/PhpString.ts'

Deno.test('PhpName writes each word with one capital', () => {
  assertEquals(new PhpName('order_status').toClassName(), 'OrderStatus')
  assertEquals(new PhpName('HTTPServer').toClassName(), 'HttpServer')
  assertEquals(new PhpName('X-Request-Id').toClassName(), 'XRequestId')
  assertEquals(new PhpName('ship_to').toVariableName(), 'shipTo')
  assertEquals(new PhpName('ID').toVariableName(), 'id')
  assertEquals(new PhpName('URLPath').toVariableName(), 'urlPath')
  assertEquals(new PhpName('in_transit').toCaseName(), 'InTransit')
})

Deno.test('PhpName keeps lower case letters after digits in the word of the digits', () => {
  assertEquals(new PhpName('2nd line').toVariableName(), '_2ndLine')
  assertEquals(new PhpName('1st').toCaseName(), '_1st')
  assertEquals(new PhpName('1st').toClassName(), '_1st')
  assertEquals(new PhpName('address_line_2').toVariableName(), 'addressLine2')
  // A capital after digits starts a new word.
  assertEquals(new PhpName('oauth2Token').toClassName(), 'Oauth2Token')
})

Deno.test('PhpName gives a valid name for any text', () => {
  assertEquals(new PhpName('2fa').toClassName(), '_2fa')
  assertEquals(new PhpName('2fa').toVariableName(), '_2fa')
  assertEquals(new PhpName('2fa').toCaseName(), '_2fa')
  assertEquals(new PhpName('名前').toClassName(), '名前')
  // The trap: a text with no letter and no digit has no word. It is named
  // after its characters, so `+` and `-` do not get one name.
  assertEquals(new PhpName('').toCaseName(), 'Empty')
  assertEquals(new PhpName('+').toCaseName(), 'U43')
  assertEquals(new PhpName('-').toCaseName(), 'U45')
  assertEquals(new PhpName('').toVariableName(), 'empty')
  assertEquals(new PhpName('_').toClassName(), 'U95')
})

Deno.test('PhpName keeps a class from the name of a keyword or of a type of PHP', () => {
  // PHP reads the name of a class in any case.
  assertEquals(new PhpName('list').toClassName(), 'List_')
  assertEquals(new PhpName('String').toClassName(), 'String_')
  assertEquals(new PhpName('CLASS').toClassName(), 'Class_')
  assertEquals(new PhpName('Order').toClassName(), 'Order')
  // `enum` is a name that a class can have.
  assertEquals(new PhpName('enum').toClassName(), 'Enum')
})

Deno.test('PhpName lets a case have the name of any keyword but class', () => {
  assertEquals(new PhpName('list').toCaseName(), 'List')
  assertEquals(new PhpName('default').toCaseName(), 'Default')
  assertEquals(new PhpName('class').toCaseName(), 'Class_')
})

Deno.test('PhpName lets a variable have the name of any keyword but this', () => {
  assertEquals(new PhpName('class').toVariableName(), 'class')
  assertEquals(new PhpName('this').toVariableName(), 'this_')
})

Deno.test('PhpNameScope gives the second claim of a name a number', () => {
  const scope = new PhpNameScope(['data'])

  assertEquals(scope.claim('userId'), 'userId')
  assertEquals(scope.claim('userId'), 'userId2')
  assertEquals(scope.claim('userId'), 'userId3')
  assertEquals(scope.claim('data'), 'data2')
})

Deno.test('PhpString escapes a backslash and a quote, and nothing else', () => {
  assertEquals(`${new PhpString("it's")}`, "'it\\'s'")
  assertEquals(`${new PhpString('a\\b')}`, "'a\\\\b'")
  // The trap: in double quotes PHP would read `$name` and `{$x}` as code.
  assertEquals(`${new PhpString('$name {$x} "q"\n')}`, '\'$name {$x} "q"\n\'')
  assertEquals(`${new PhpString('a\uD83Db')}`, "'a�b'")
})

Deno.test('an identifier renders the head of its declaration', () => {
  assertEquals(`${createClass('Order')}`, 'class Order')
  assertEquals(
    `${createClass('Order', { modifiers: 'final readonly' })}`,
    'final readonly class Order',
  )
  assertEquals(`${createEnum('OrderStatus')}`, 'enum OrderStatus')
  assertEquals(`${createInterface('HasId')}`, 'interface HasId')
  assertEquals(`${createTrait('ReadsJson')}`, 'trait ReadsJson')
  assertEquals(createClass('Order').name, 'Order')
})

Deno.test('the Lang makes an identifier of each kind, and refuses a kind of another language', () => {
  assertEquals(
    `${php.toIdentifier({ name: 'Order', type: 'class', typeName: 'final' })}`,
    'final class Order',
  )
  assertEquals(`${php.toIdentifier({ name: 'Status', type: 'enum' })}`, 'enum Status')
  assertThrows(
    () => php.toIdentifier({ name: 'Order', type: 'struct' }),
    Error,
    'Unknown PHP entity type: struct',
  )
})

Deno.test('a name is one class in a folder', () => {
  assertEquals(php.toNameScope?.({ path: '@/Model/Order.php' }), '@/Model')
})

Deno.test('toNamespace reads the folders of a file below basePath', () => {
  assertEquals(toNamespace('@/Model/Order.php', fillers.RunSettings), 'Model')
  assertEquals(toNamespace('@/Api/Model/Order.php', fillers.RunSettings), 'Api\\Model')
  // A file at the top is in the global namespace.
  assertEquals(toNamespace('@/Order.php', fillers.RunSettings), '')
})

Deno.test('toNamespace starts from the prefix of the package of a file', () => {
  const settings = {
    ...fillers.RunSettings,
    packages: [{ rootPath: './src', moduleName: 'Acme\\Shop\\' }],
  }

  assertEquals(toNamespace('@/src/Order.php', settings), 'Acme\\Shop')
  assertEquals(toNamespace('@/src/Model/Order.php', settings), 'Acme\\Shop\\Model')
  // A file outside the package has the namespace of its folders.
  assertEquals(toNamespace('@/lib/Order.php', settings), 'lib')
})

Deno.test('toNamespace refuses a folder that is not a PHP name', () => {
  assertThrows(
    () => toNamespace('@/pet-store/Order.php', fillers.RunSettings),
    Error,
    "'pet-store' is not a PHP name",
  )
})

Deno.test('an import of a class of a library is a use line', () => {
  assertEquals(
    `${new PhpImport({ name: 'GuzzleHttp\\Client', path: nothing, alias: nothing })}`,
    'use GuzzleHttp\\Client;',
  )
  assertEquals(
    `${PhpImport.fromConcise({ name: 'GuzzleHttp\\Client', alias: 'HttpClient' })}`,
    'use GuzzleHttp\\Client as HttpClient;',
  )
})

Deno.test('a file writes a use line for a class of another namespace only', () => {
  const file = new PhpFile({ path: normalizeWorkspacePath('@/Model/Order.php'), settings: fillers.RunSettings })

  file.addImports([
    PhpImport.fromConcise('JsonSerializable'),
    PhpImport.fromConcise('DateTimeImmutable'),
    // The engine registers these two for definitions in other files.
    PhpImport.fromConcise({ name: 'Address', path: '@/Model/Address.php' }),
    PhpImport.fromConcise({ name: 'Money', path: '@/Shared/Money.php' }),
    PhpImport.fromConcise('JsonSerializable'),
    // The trap: one class by its full name and by its file is one use line.
    PhpImport.fromConcise('Shared\\Money'),
  ])

  assertEquals(
    `${file}`,
    `<?php

// Code generated by Skmtc. DO NOT EDIT.

declare(strict_types=1);

namespace Model;

use DateTimeImmutable;
use JsonSerializable;
use Shared\\Money;
`,
  )
})

Deno.test('a file in the global namespace writes no use line for a name with no namespace', () => {
  // The trap: PHP warns that `use JsonSerializable;` has no effect there.
  const file = new PhpFile({ path: normalizeWorkspacePath('@/Order.php'), settings: fillers.RunSettings })

  file.addImports([
    PhpImport.fromConcise('JsonSerializable'),
    PhpImport.fromConcise('Psr\\Log\\LoggerInterface'),
  ])

  assertEquals(
    `${file}`,
    `<?php

// Code generated by Skmtc. DO NOT EDIT.

declare(strict_types=1);

use Psr\\Log\\LoggerInterface;
`,
  )
})

Deno.test('a file renders custom content in place of the notice, and refuses a re-export', () => {
  const file = new PhpFile({ path: normalizeWorkspacePath('@/Order.php'), settings: fillers.RunSettings })

  file.custom = new Present('// Written by hand.')

  assertEquals(`${file}`, '<?php\n\n// Written by hand.\n\ndeclare(strict_types=1);\n')
  assertThrows(
    () => file.addReExports([{ mergeKey: () => 'a', merge: (other) => other, toString: () => '' }]),
    Error,
    'PHP has none',
  )
})

Deno.test('PhpName.with names a part of a declaration after its parent', () => {
  assertEquals(new PhpName('Order').with('ship_to').toClassName(), 'OrderShipTo')
  assertEquals(new PhpName('Order').with('lines').with('item').toClassName(), 'OrderLinesItem')
  assertEquals(new PhpName('createApiPets').with('body').toClassName(), 'CreateApiPetsBody')
  // A key with no letter and no digit is named after its characters.
  assertEquals(new PhpName('Order').with('_').toClassName(), 'OrderU95')
})

Deno.test('PhpVariableNames and PhpCaseNames give each key of one list a PHP name of its own', () => {
  const properties = new PhpVariableNames(['body'])

  assertEquals(properties.claim('user-id'), 'userId')
  assertEquals(properties.claim('user_id'), 'userId2')
  assertEquals(properties.claim('Body'), 'body2')

  const cases = new PhpCaseNames()

  assertEquals(cases.claim('in_transit'), 'InTransit')
  assertEquals(cases.claim('in-transit'), 'InTransit2')
})

Deno.test('a file fails for a short name that two classes have, and names both', () => {
  const file = new PhpFile({ path: normalizeWorkspacePath('@/Api/PetsService.php'), settings: fillers.RunSettings })

  file.addImports([PhpImport.fromConcise({ name: 'Transport', path: '@/Api/Transport.php' })])
  // The same class twice is one class.
  file.addImports([PhpImport.fromConcise('Api\\Transport')])

  assertThrows(
    () => file.addImports([PhpImport.fromConcise({ name: 'Transport', path: '@/Model/Transport.php' })]),
    Error,
    "names two classes 'Transport': 'Api\\Transport' and 'Model\\Transport'",
  )
  // PHP reads the name of a class in any case.
  assertThrows(
    () => file.addImports([PhpImport.fromConcise('GuzzleHttp\\TRANSPORT')]),
    Error,
    'names two classes',
  )

  // An alias gives the second class a name of its own.
  file.addImports([PhpImport.fromConcise({ name: 'Model\\Transport', alias: 'TransportModel' })])

  assertEquals(
    `${file}`,
    '<?php\n\n// Code generated by Skmtc. DO NOT EDIT.\n\ndeclare(strict_types=1);\n\nnamespace Api;\n\nuse Model\\Transport as TransportModel;\n',
  )
})

Deno.test('a method identifier renders its modifiers and the function keyword', () => {
  assertEquals(`${createMethod('getPet')}`, 'public function getPet')
  assertEquals(
    `${createMethod('fromArray', { modifiers: 'public static' })}`,
    'public static function fromArray',
  )
  assertEquals(
    `${php.toIdentifier({ name: 'getPet', type: 'method', typeName: 'public' })}`,
    'public function getPet',
  )
})
