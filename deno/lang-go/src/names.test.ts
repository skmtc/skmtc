import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { nothing, Present } from '@skmtc/core/Nothing'
import { fillers } from '@skmtc/core/testing'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { assertEquals, assertThrows } from '@std/assert'
import { GoFile } from '@/src/GoFile.ts'
import { GoIdentifier } from '@/src/GoIdentifier.ts'
import { GoImport } from '@/src/GoImport.ts'
import { GoName } from '@/src/GoName.ts'
import { GoNameScope } from '@/src/GoNameScope.ts'
import { createAlias, createFunction, createMethod, createType } from '@/src/createIdentifier.ts'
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
  // The trap: `_` alone is the blank name of Go, which code cannot read.
  assertEquals(new GoName('').toUnexported(), 'x')
  assertEquals(new GoName('_').toUnexported(), 'x')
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

Deno.test('GoName keeps a file name from a word that go build reads as a rule', () => {
  // The trap: `maintenance_windows.generated.go` is built on Windows only.
  assertEquals(new GoName('MaintenanceWindows').toFileName(), 'maintenance_windows_file')
  assertEquals(new GoName('NodeJs').toFileName(), 'node_js_file')
  assertEquals(new GoName('PetTest').toFileName(), 'pet_test_file')
  // A name of one word has no rule.
  assertEquals(new GoName('Windows').toFileName(), 'windows')
})

Deno.test('GoName has no initialism that its words cannot give', () => {
  // A word is letters or digits, so `utf8` is two words.
  assertEquals(new GoName('utf8_string').toExported(), 'Utf8String')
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

Deno.test('toStringLiteral writes no character that Go refuses in a source file', () => {
  // A byte order mark is an escape, and half of a surrogate pair is U+FFFD.
  assertEquals(toStringLiteral('a\uFEFFb'), '"a\\ufeffb"')
  assertEquals(toStringLiteral('a\uD83Db'), '"a\uFFFDb"')
  assertEquals(toStringLiteral('\u{1F600}'), '"\u{1F600}"')
})

Deno.test('GoName cuts a word by code point', () => {
  // U+20BB7 is two units: half of it is not a letter.
  // A letter with no capital form gets the `X` that makes the name exported.
  assertEquals(new GoName('\u{20BB7}\u91CE').toExported(), 'X\u{20BB7}\u91CE')
  assertEquals(new GoName('pet \u{20BB7}\u91CE').toUnexported(), 'pet\u{20BB7}\u91CE')
})

Deno.test('GoName leaves out a mark that a change of case adds', () => {
  // The trap: the lower case of the Turkish capital dotted I is `i` and a
  // combining dot, which Go refuses in a name.
  assertEquals(new GoName('\u0130stanbul').toUnexported(), 'istanbul')
  assertEquals(new GoName('BEKL\u0130YOR').toExported(), 'Bekliyor')
  assertEquals(new GoName('\u0130stanbul').toFileName(), 'istanbul')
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

Deno.test('GoIdentifier refuses a method with no receiver', () => {
  assertThrows(() => new GoIdentifier({ name: 'Get', type: 'method' }), Error, 'has no receiver')
})

Deno.test('toPackageName names the package after the folder of the file', () => {
  assertEquals(toPackageName('@/petstore/pet.go', fillers.RunSettings), 'petstore')
  assertEquals(toPackageName('@/pet.go', { ...fillers.RunSettings, basePath: './pkg/pet-store' }), 'petstore')
  assertEquals(toPackageName('@/pet.go', fillers.RunSettings), 'api')
  assertEquals(toPackageName('@/pet.go', { ...fillers.RunSettings, basePath: '.' }), 'api')
  // A keyword and a name that starts with a digit cannot be a package.
  assertEquals(toPackageName('@/type/pet.go', fillers.RunSettings), 'api')
  assertEquals(toPackageName('@/2024/pet.go', fillers.RunSettings), 'api')
  // `package main` is a program, and needs a function `main`.
  assertEquals(toPackageName('@/main/pet.go', fillers.RunSettings), 'api')
})

Deno.test('GoImport knows the standard library by its path', () => {
  assertEquals(new GoImport({ path: 'net/http', alias: nothing }).group, 'standard')
  assertEquals(new GoImport({ path: 'github.com/google/go-querystring/query', alias: nothing }).group, 'external')
  assertEquals(new GoImport({ path: '@/pet.go', alias: nothing }).group, 'project')
  assertEquals(`${new GoImport({ path: 'net/url', alias: new Present('neturl') })}`, 'neturl "net/url"')
})

Deno.test('GoFile renders the notice, the package and two sorted groups of imports', () => {
  const file = new GoFile({ path: normalizeWorkspacePath('@/petstore/pets.generated.go'), settings: fillers.RunSettings })

  file.addImports([
    new GoImport({ path: 'net/url', alias: nothing }),
    new GoImport({ path: 'github.com/google/go-querystring/query', alias: nothing }),
    new GoImport({ path: 'context', alias: nothing }),
    new GoImport({ path: 'context', alias: nothing }),
    // A file of the same folder is in the same package: no import.
    new GoImport({ path: '@/petstore/pet.generated.go', alias: nothing })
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
  const file = new GoFile({ path: normalizeWorkspacePath('@/pet.go'), settings: fillers.RunSettings })

  assertEquals(`${file}`, '// Code generated by Skmtc. DO NOT EDIT.\n\npackage api\n')
})

Deno.test('GoFile renders custom content in place of the notice', () => {
  const file = new GoFile({ path: normalizeWorkspacePath('@/pet.go'), settings: fillers.RunSettings })

  file.custom = new Present('// Written by hand.')

  assertEquals(`${file}`, '// Written by hand.\n\npackage api\n')
})

Deno.test('GoFile refuses a definition from another folder', () => {
  const file = new GoFile({ path: normalizeWorkspacePath('@/petstore/pets.go'), settings: fillers.RunSettings })

  assertThrows(
    () => file.addImports([new GoImport({ path: '@/models/pet.go', alias: nothing })]),
    Error,
    'in another Go package'
  )
})

Deno.test('GoFile refuses a name that go build reads as a test or as one target', () => {
  const toFile = (path: WorkspacePath) => () => new GoFile({ path, settings: fillers.RunSettings })

  assertThrows(toFile(normalizeWorkspacePath('@/pets_test.go')), Error, 'as a test')
  assertThrows(toFile(normalizeWorkspacePath('@/pets_windows.go')), Error, "for 'windows' only")
  // The trap: Go cuts the name at the first dot, so `.generated` hides nothing.
  assertThrows(toFile(normalizeWorkspacePath('@/pets_windows.generated.go')), Error, "for 'windows' only")
  assertThrows(toFile(normalizeWorkspacePath('@/node_js.generated.go')), Error, "for 'js' only")
  assertThrows(toFile(normalizeWorkspacePath('@/pets_linux_test.generated.go')), Error, "for 'linux' only")
  assertThrows(toFile(normalizeWorkspacePath('@/cpu_riscv.go')), Error, "for 'riscv' only")
  assertThrows(toFile(normalizeWorkspacePath('@/ibm_zos.go')), Error, "for 'zos' only")

  // None of these is a build rule.
  toFile(normalizeWorkspacePath('@/windows.go'))()
  toFile(normalizeWorkspacePath('@/pets_test.generated.go'))()
  toFile(normalizeWorkspacePath('@/pet_status.go'))()
  toFile(normalizeWorkspacePath('@/windows_service.go'))()
})

Deno.test('GoFile refuses a file or a folder that go build leaves out', () => {
  const toFile = (path: WorkspacePath) => () => new GoFile({ path, settings: fillers.RunSettings })

  assertThrows(toFile(normalizeWorkspacePath('@/_pets.go')), Error, "leaves out '_pets.go'")
  assertThrows(toFile(normalizeWorkspacePath('@/.pets.go')), Error, "leaves out '.pets.go'")
  assertThrows(toFile(normalizeWorkspacePath('@/_gen/pets.go')), Error, "leaves out '_gen'")
  assertThrows(toFile(normalizeWorkspacePath('@/testdata/pets.go')), Error, "leaves out 'testdata'")
  assertThrows(toFile(normalizeWorkspacePath('@/vendor/pets.go')), Error, "leaves out 'vendor'")
})

Deno.test('GoFile does not read the folders of the base path', () => {
  // go build leaves a folder out only below the folder where it runs,
  // so a module in './.generated/sdk' or below '/work/_temp' builds.
  const toFile = (basePath: string) => () => new GoFile({ path: normalizeWorkspacePath('@/pets.go'), settings: { ...fillers.RunSettings, basePath } })

  toFile('./.generated/sdk')()
  toFile('/home/runner/work/_temp/sdk')()
  toFile('.')()
})

Deno.test('GoFile refuses a folder that ends in a dot', () => {
  const toFile = (path: WorkspacePath) => () => new GoFile({ path, settings: fillers.RunSettings })

  assertThrows(toFile(normalizeWorkspacePath('@/_gen./pets.go')), Error, "leaves out '_gen.'")
  assertThrows(toFile(normalizeWorkspacePath('@/.../pets.go')), Error, "leaves out '...'")
})

Deno.test('GoFile sorts an import by its path, with or without an alias', () => {
  const file = new GoFile({ path: normalizeWorkspacePath('@/pets.go'), settings: fillers.RunSettings })

  file.addImports([
    new GoImport({ path: 'strings', alias: nothing }),
    new GoImport({ path: 'net/url', alias: new Present('neturl') }),
    new GoImport({ path: 'net/url', alias: nothing }),
    new GoImport({ path: 'fmt', alias: new Present('b') }),
    new GoImport({ path: 'fmt', alias: new Present('a') }),
    new GoImport({ path: 'context', alias: nothing })
  ])

  // The order that `gofmt` writes: by path, then by alias, with no alias first.
  const expected = ['\t"context"', '\ta "fmt"', '\tb "fmt"', '\t"net/url"', '\tneturl "net/url"', '\t"strings"']

  assertEquals(`${file}`.split('\n').slice(5, 11), expected)

  // The bytes do not depend on the order of registration.
  const reversed = new GoFile({ path: normalizeWorkspacePath('@/pets.go'), settings: fillers.RunSettings })

  reversed.addImports([...file.imports.values()].toReversed())

  assertEquals(`${reversed}`, `${file}`)
})
