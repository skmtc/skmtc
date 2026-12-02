import type { GenerateContextType } from '@skmtc/core/generate'
import { assertEquals, assertThrows } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { CsFile } from '@/src/CsFile.ts'
import { CsDefinition } from '@/src/CsDefinition.ts'
import { CsIdentifier } from '@/src/CsIdentifier.ts'
import { CsImport } from '@/src/CsImport.ts'
import { csharp } from '@/src/CsLang.ts'
import { CsName } from '@/src/CsName.ts'
import { CsNameScope } from '@/src/CsNameScope.ts'
import {
  createAlias,
  createClass,
  createEnum,
  createInterface,
  createRecord,
  toCsEntityType
} from '@/src/createIdentifier.ts'
import { csKeywords, csRecordMembers } from '@/src/keywords.ts'
import { toInlineTypeName } from '@/src/toInlineTypeName.ts'
import { toNamespaceName } from '@/src/toNamespaceName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

Deno.test('CsName writes each word with a capital, and an abbreviation as a word', () => {
  assertEquals(new CsName('petId').toPascal(), 'PetId')
  assertEquals(new CsName('api_url').toPascal(), 'ApiUrl')
  assertEquals(new CsName('HTTPServer').toPascal(), 'HttpServer')
  assertEquals(new CsName('X-Request-Id').toPascal(), 'XRequestId')
  assertEquals(new CsName('PetID').toCamel(), 'petId')
  assertEquals(new CsName('URLPath').toCamel(), 'urlPath')
})

Deno.test('CsName gives a valid name for any text', () => {
  assertEquals(new CsName('2fa').toPascal(), '_2Fa')
  assertEquals(new CsName('2fa').toCamel(), '_2Fa')
  assertEquals(new CsName('+1').toPascal(), '_1')
  assertEquals(new CsName('').toPascal(), '_')
  assertEquals(new CsName('').toCamel(), '_')
  // A script with no capitals is a name as it is.
  assertEquals(new CsName('名前').toPascal(), '名前')
})

Deno.test('CsName writes a keyword as a name with @, and only in camel case', () => {
  assertEquals(new CsName('class').toCamel(), '@class')
  assertEquals(new CsName('Namespace').toCamel(), '@namespace')
  assertEquals(new CsName('class').toPascal(), 'Class')
  assertEquals(new CsName('className').toCamel(), 'className')
})

Deno.test('CsName leaves out a letter that C# refuses in a name', () => {
  // The trap: U+20000 is a letter, and C# refuses each character above U+FFFF.
  assertEquals(new CsName(`pet${String.fromCodePoint(0x20000)}id`).toPascal(), 'PetId')
})

Deno.test('CsName leaves out a mark that a change of case adds', () => {
  // The lower case of the Turkish capital dotted I is `i` and a combining dot.
  assertEquals(new CsName('İD').toCamel(), 'id')
})

Deno.test('no keyword has a capital, so a Pascal case name is never one', () => {
  assertEquals(
    Array.from(csKeywords).filter(keyword => keyword !== keyword.toLowerCase()),
    []
  )
})

Deno.test('CsNameScope gives the second claim of a name a number', () => {
  const names = new CsNameScope(['Pet', ...csRecordMembers])

  assertEquals(names.claim('UserId'), 'UserId')
  assertEquals(names.claim('UserId'), 'UserId2')
  assertEquals(names.claim('UserId'), 'UserId3')
  // The name of the record itself, and a member that every record has.
  assertEquals(names.claim('Pet'), 'Pet2')
  assertEquals(names.claim('Equals'), 'Equals2')
})

Deno.test('toStringLiteral writes a string that C# reads back', () => {
  assertEquals(toStringLiteral('a "b" \\ c\n'), '"a \\"b\\" \\\\ c\\n"')
})

Deno.test('toStringLiteral writes no character that ends a line in C#', () => {
  const lineEnds = [0x85, 0x2028, 0x2029].map(code => String.fromCharCode(code)).join('')

  assertEquals(toStringLiteral(`a${lineEnds}b`), '"a\\u0085\\u2028\\u2029b"')
  // Half of a surrogate pair is not a character.
  assertEquals(toStringLiteral(`a${String.fromCharCode(0xd800)}b`), `"a${String.fromCharCode(0xfffd)}b"`)
})

Deno.test('toInlineTypeName names an inline schema from its place in the document', () => {
  const toName = (frames: string[]) => toInlineTypeName(new StackTrail(frames))

  assertEquals(toName(['components', 'schemas', 'Order', 'properties', 'shipTo']), 'OrderShipTo')
  assertEquals(
    toName(['components', 'schemas', 'Order', 'properties', 'lines', 'items']),
    'OrderLinesItem'
  )
  assertEquals(
    toName(['components', 'schemas', 'Order', 'properties', 'extra', 'additionalProperties']),
    'OrderExtraValue'
  )
  // The trap: a property named `items` is a key, and not the keyword.
  assertEquals(toName(['components', 'schemas', 'Order', 'properties', 'items']), 'OrderItems')
  assertEquals(
    toName(['paths', '/pets', 'post', 'requestBody', 'content', 'application/json', 'schema']),
    'PetsPostBody'
  )
})

Deno.test('toInlineTypeName keeps two keys with no letter and no digit apart', () => {
  const toName = (key: string) =>
    toInlineTypeName(new StackTrail(['components', 'schemas', 'Order', 'properties', key]))

  assertEquals(toName('_'), 'OrderU95')
  assertEquals(toName('-'), 'OrderU45')
  assertEquals(toName(''), 'OrderEmpty')
})

Deno.test('CsIdentifier renders the head of each kind of declaration', () => {
  assertEquals(`${createRecord('Pet')}`, 'public sealed partial record Pet')
  assertEquals(`${createEnum('PetStatus')}`, 'public enum PetStatus')
  assertEquals(`${createClass('Tags')}`, 'public sealed partial class Tags')
  assertEquals(`${createInterface('IPetsClient')}`, 'public partial interface IPetsClient')
  assertEquals(`${createAlias('PetId')}`, 'global using PetId = ')
})

Deno.test('CsIdentifier writes internal for a name that is not exported', () => {
  assertEquals(
    `${new CsIdentifier({ name: 'Pet', type: 'record', exported: false })}`,
    'internal sealed partial record Pet'
  )
})

Deno.test('toCsEntityType refuses the kind of another language', () => {
  assertEquals(toCsEntityType('record'), 'record')
  assertThrows(() => toCsEntityType('variable'), Error, 'Unknown C# entity type: variable')
})

Deno.test('toNamespaceName names the namespace after the project and the folders of the file', () => {
  assertEquals(toNamespaceName('@/Pet.cs', { basePath: './src/pet-store' }), 'PetStore')
  assertEquals(toNamespaceName('@/models/Pet.cs', { basePath: './src/pet-store' }), 'PetStore.Models')
  assertEquals(toNamespaceName('@/Pet.cs', undefined), 'Api')
  assertEquals(toNamespaceName('@/models/v2/Pet.cs', {}), 'Api.Models.V2')
  // A folder that is a keyword or starts with a digit is still a name.
  assertEquals(toNamespaceName('@/class/2024/Pet.cs', { basePath: '.' }), 'Api.Class._2024')
})

Deno.test('the scope of a name is the folder of its file', () => {
  assertEquals(csharp.toNameScope?.({ path: '@/models/Pet.cs' }), '@/models')
  assertEquals(csharp.toNameScope?.({ path: '@/models/Order.cs' }), '@/models')
})

Deno.test('CsImport names a library namespace, or the namespace of a project file', () => {
  const settings = { basePath: './Petstore' }

  assertEquals(new CsImport({ path: 'System.Text.Json' }).toNamespace(settings), 'System.Text.Json')
  assertEquals(new CsImport({ path: '@/Models/Pet.cs' }).toNamespace(settings), 'Petstore.Models')
  assertEquals(`${new CsImport({ path: 'System' })}`, 'using System;')
})

// A definition reads one flag of the context when it is made. The engine
// is not a part of these tests, so the context is a claim here.
const context = { capturesRender: false } as GenerateContextType

const toFile = (path = '@/Pet.cs') => new CsFile({ path, settings: { basePath: './Petstore' } })

Deno.test('CsFile renders the notice, the sorted usings, the namespace and the definitions', () => {
  const file = toFile()

  file.addImports([
    new CsImport({ path: 'Acme.Json' }),
    new CsImport({ path: 'System.Text.Json.Serialization' }),
    new CsImport({ path: 'System.Text.Json' }),
    new CsImport({ path: 'System' }),
    new CsImport({ path: 'System.Text.Json' })
  ])

  file.addDefinition(
    csharp.toDefinition({ context, identifier: createRecord('Pet'), value: ';' })
  )

  assertEquals(
    `${file}`,
    `// <auto-generated/>
#nullable enable

using System;
using System.Text.Json;
using System.Text.Json.Serialization;
using Acme.Json;

namespace Petstore;

public sealed partial record Pet;
`
  )
})

Deno.test('CsFile renders no using for a file of its own namespace', () => {
  const file = toFile()

  file.addImports([new CsImport({ path: '@/Owner.cs' }), new CsImport({ path: '@/Models/Tag.cs' })])

  assertEquals(
    `${file}`,
    `// <auto-generated/>
#nullable enable

using Petstore.Models;
`
  )
})

Deno.test('CsFile renders an alias above the usings, and no namespace for aliases only', () => {
  const file = toFile('@/PetId.cs')

  file.addDefinition(
    new CsDefinition({ context, identifier: createAlias('PetId'), value: 'string;' })
  )

  assertEquals(
    `${file}`,
    `// <auto-generated/>
#nullable enable

global using PetId = string;
`
  )

  file.addImports([new CsImport({ path: 'System' })])
  file.addDefinition(
    new CsDefinition({ context, identifier: createRecord('Pet'), value: ';' })
  )

  // The trap: C# refuses an alias below another using or below the namespace.
  assertEquals(
    `${file}`,
    `// <auto-generated/>
#nullable enable

global using PetId = string;

using System;

namespace Petstore;

public sealed partial record Pet;
`
  )
})

Deno.test('CsFile keeps the first definition of a name', () => {
  const file = toFile()

  file.addDefinition(
    new CsDefinition({ context, identifier: createRecord('Pet'), value: ';' })
  )
  file.addDefinition(
    new CsDefinition({ context, identifier: createRecord('Pet'), value: ' { }' })
  )

  assertEquals(file.findDefinitions({ type: 'record' })?.length, 1)
  assertEquals(file.findDefinitions({ type: 'enum' }), undefined)
})

Deno.test('CsFile renders custom content in place of the notice', () => {
  const file = toFile()

  file.custom = '// Hand-made.'

  assertEquals(`${file}`, '// Hand-made.\n')
})

Deno.test('CsFile refuses a re-export, and an import of another language', () => {
  const file = toFile()

  assertThrows(() => file.addReExports([{} as never]), Error, 'C# has none')
  assertThrows(
    () => file.addImports([{ module: 'zod' } as never]),
    Error,
    'it is not a C# import'
  )
})
