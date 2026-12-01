import { assertEquals, assertThrows } from '@std/assert'
import { StackTrail } from '@skmtc/core'
import { GoFile } from '@/src/GoFile.ts'
import { GoImport } from '@/src/GoImport.ts'
import { GoName } from '@/src/GoName.ts'
import { GoNameScope } from '@/src/GoNameScope.ts'
import { createAlias, createFunction, createMethod, createType } from '@/src/createIdentifier.ts'
import { toInlineTypeName } from '@/src/toInlineTypeName.ts'
import { toPackageName } from '@/src/toPackageName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

Deno.test('GoName writes an initialism in one case', () => {
  assertEquals(new GoName('petId').toExported(), 'PetID')
  assertEquals(new GoName('api_url').toExported(), 'APIURL')
  assertEquals(new GoName('HTTPServer').toExported(), 'HTTPServer')
  assertEquals(new GoName('X-Request-Id').toExported(), 'XRequestID')
  assertEquals(new GoName('petId').toUnexported(), 'petID')
  assertEquals(new GoName('ID').toUnexported(), 'id')
  assertEquals(new GoName('URLPath').toUnexported(), 'urlPath')
})

Deno.test('GoName gives a valid name for any text', () => {
  assertEquals(new GoName('2fa').toExported(), 'X2Fa')
  assertEquals(new GoName('2fa').toUnexported(), '_2Fa')
  assertEquals(new GoName('+1').toExported(), 'X1')
  assertEquals(new GoName('').toExported(), 'X')
  assertEquals(new GoName('').toUnexported(), '_')
  // A script with no capitals has no exported form of its own.
  assertEquals(new GoName('名前').toExported(), 'X名前')
  assertEquals(new GoName('名前').toUnexported(), '名前')
})

Deno.test('GoName keeps a parameter from hiding a keyword or a type of Go', () => {
  assertEquals(new GoName('type').toUnexported(), 'type_')
  assertEquals(new GoName('string').toUnexported(), 'string_')
  assertEquals(new GoName('Type').toExported(), 'Type')
})

Deno.test('GoName writes a file name in lower case with underscores', () => {
  assertEquals(new GoName('PetStatus').toFileName(), 'pet_status')
  assertEquals(new GoName('HTTPServer').toFileName(), 'http_server')
  assertEquals(new GoName('').toFileName(), 'x')
})

Deno.test('GoNameScope gives the second claim of a name a number', () => {
  const scope = new GoNameScope(['ctx'])

  assertEquals(scope.claim('UserID'), 'UserID')
  assertEquals(scope.claim('UserID'), 'UserID2')
  assertEquals(scope.claim('UserID'), 'UserID3')
  assertEquals(scope.claim('ctx'), 'ctx2')
})

Deno.test('toStringLiteral writes a string that Go reads back', () => {
  assertEquals(toStringLiteral('a"b\\c\n'), '"a\\"b\\\\c\\n"')
})

Deno.test('toInlineTypeName names an inline schema from its place in the document', () => {
  const toTrail = (pointer: string) => new StackTrail(pointer.split('/'))

  assertEquals(toInlineTypeName(toTrail('components/schemas/Order/properties/shipTo')), 'OrderShipTo')
  assertEquals(
    toInlineTypeName(toTrail('components/schemas/Order/properties/lines/items')),
    'OrderLinesItem'
  )
  // A property named as a keyword is a key, and keeps its own name.
  assertEquals(
    toInlineTypeName(toTrail('components/schemas/Order/properties/items')),
    'OrderItems'
  )
  assertEquals(
    toInlineTypeName(
      new StackTrail([
        'paths',
        '/pets/{petId}',
        'post',
        'requestBody',
        'content',
        'application/json',
        'schema'
      ])
    ),
    'PetsPetIDPostBody'
  )
})

Deno.test('GoIdentifier renders the head of each kind of declaration', () => {
  assertEquals(`${createType('Pet')}`, 'type Pet ')
  assertEquals(`${createAlias('Timestamp')}`, 'type Timestamp = ')
  assertEquals(`${createFunction('newServices')}`, 'func newServices')
  assertEquals(`${createMethod('Get', { receiver: '*PetsService' })}`, 'func (s *PetsService) Get')
})

Deno.test('GoIdentifier keys a method with its receiver', () => {
  // Two services can each have a method named Get.
  assertEquals(createMethod('Get', { receiver: '*PetsService' }).declarationKey(), '*PetsService.Get')
  assertEquals(createType('Get').declarationKey(), 'Get')
})

Deno.test('toPackageName names the package after the folder of the file', () => {
  assertEquals(toPackageName('@/petstore/pet.go', undefined), 'petstore')
  assertEquals(toPackageName('@/pet.go', { basePath: './pkg/pet-store' }), 'petstore')
  assertEquals(toPackageName('@/pet.go', undefined), 'api')
  assertEquals(toPackageName('@/pet.go', { basePath: '.' }), 'api')
  // A keyword and a name that starts with a digit cannot be a package.
  assertEquals(toPackageName('@/type/pet.go', undefined), 'api')
  assertEquals(toPackageName('@/2024/pet.go', undefined), 'api')
})

Deno.test('GoImport knows the standard library by its path', () => {
  assertEquals(new GoImport({ path: 'net/http' }).group, 'standard')
  assertEquals(new GoImport({ path: 'github.com/google/go-querystring/query' }).group, 'external')
  assertEquals(new GoImport({ path: '@/pet.go' }).group, 'project')
  assertEquals(`${new GoImport({ path: 'net/url', alias: 'neturl' })}`, 'neturl "net/url"')
})

Deno.test('GoFile renders the notice, the package and two sorted groups of imports', () => {
  const file = new GoFile({ path: '@/petstore/pets.generated.go', settings: undefined })

  file.addImports([
    new GoImport({ path: 'net/url' }),
    new GoImport({ path: 'github.com/google/go-querystring/query' }),
    new GoImport({ path: 'context' }),
    new GoImport({ path: 'context' }),
    // A file of the same folder is in the same package: no import.
    new GoImport({ path: '@/petstore/pet.generated.go' })
  ])

  assertEquals(
    `${file}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package petstore

import (
	"context"
	"net/url"

	"github.com/google/go-querystring/query"
)
`
  )
})

Deno.test('GoFile renders no import block for a file with no imports', () => {
  const file = new GoFile({ path: '@/pet.go', settings: undefined })

  assertEquals(`${file}`, '// Code generated by Skmtc. DO NOT EDIT.\n\npackage api\n')
})

Deno.test('GoFile refuses a definition from another folder', () => {
  const file = new GoFile({ path: '@/petstore/pets.go', settings: undefined })

  assertThrows(
    () => file.addImports([new GoImport({ path: '@/models/pet.go' })]),
    Error,
    'in another Go package'
  )
})

Deno.test('GoFile refuses a name that go build reads as a test or as one target', () => {
  assertThrows(() => new GoFile({ path: '@/pets_test.go', settings: undefined }), Error, '_test.go')
  assertThrows(() => new GoFile({ path: '@/pets_windows.go', settings: undefined }), Error)
  assertThrows(() => new GoFile({ path: '@/_pets.go', settings: undefined }), Error)

  // None of these is a build constraint.
  new GoFile({ path: '@/windows.go', settings: undefined })
  new GoFile({ path: '@/pets_windows.generated.go', settings: undefined })
  new GoFile({ path: '@/pet_status.go', settings: undefined })
})
