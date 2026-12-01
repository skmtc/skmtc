import { assertEquals } from '@std/assert'
import { fromLinterPath, toLinterPath } from '@/lib/lint-paths.ts'

// The second argument says "on Windows", so these run on every system.

Deno.test('a Windows path goes to the linter as a file URL has it', () => {
  // The trap: the linter joins a $ref to its file's path on `/` only. With
  // `C:\specs\api.yaml` as the base, `parts/pet.yaml` became `/parts/pet.yaml`,
  // which is read from the root of the drive.
  assertEquals(toLinterPath('C:\\specs\\api.yaml', true), '/C:/specs/api.yaml')
})

Deno.test('a path from the linter is a Windows path again', () => {
  assertEquals(fromLinterPath('/C:/specs/parts/pet.yaml', true), 'C:\\specs\\parts\\pet.yaml')
})

Deno.test('no path stays no path: the linter then reads no other file', () => {
  assertEquals(toLinterPath('', true), '')
})

Deno.test('on other systems a path is not changed, also one with a backslash', () => {
  assertEquals(toLinterPath('/specs/a\\b.yaml', false), '/specs/a\\b.yaml')
  assertEquals(fromLinterPath('/specs/a\\b.yaml', false), '/specs/a\\b.yaml')
})
