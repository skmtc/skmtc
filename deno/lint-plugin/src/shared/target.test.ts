import { assertEquals } from '@std/assert'
import { stub } from '@std/testing/mock'
import { isGeneratorSource } from './target.ts'

Deno.test('target: generator source under a project .skmtc tree is in scope', () => {
  assertEquals(isGeneratorSource('/root/.skmtc/lab/gen-thing/src/Value.ts'), true)
  assertEquals(isGeneratorSource('/root/.skmtc/lab/gen-thing/mod.ts'), true)
  assertEquals(isGeneratorSource('/root/skmtc-generators/gen-zod/src/ZodObject.tsx'), true)
})

Deno.test('target: tests and the trees that legitimately break the rules are out of scope', () => {
  assertEquals(isGeneratorSource('/gen-thing/src/Value.test.ts'), false)
  assertEquals(isGeneratorSource('/gen-thing/src/Value.spec.tsx'), false)
  assertEquals(isGeneratorSource('/gen-thing/src/Value.bench.ts'), false)
  assertEquals(isGeneratorSource('/gen-thing/demo/run.ts'), false)
  assertEquals(isGeneratorSource('/gen-thing/scripts/seed.ts'), false)
  assertEquals(isGeneratorSource('/gen-thing/examples/basic.ts'), false)
  assertEquals(isGeneratorSource('/gen-thing/node_modules/x/index.ts'), false)
})

Deno.test('target: a generator own dot-directories are out of scope, .skmtc is not', () => {
  assertEquals(isGeneratorSource('/root/gen-thing/.scripts/generate.ts'), false)
  assertEquals(isGeneratorSource('/root/gen-thing/.github/build.ts'), false)
  assertEquals(isGeneratorSource('file:///root/.skmtc/lab/gen-thing/src/Value.ts'), true)
})

Deno.test('target: a directory whose name merely contains an excluded word stays in scope', () => {
  assertEquals(isGeneratorSource('/root/kotlin-demos/gen-thing/src/Value.ts'), true)
  assertEquals(isGeneratorSource('/root/gen-thing/src/testing.ts'), true)
})

Deno.test('target: windows paths are scoped the same as posix ones', () => {
  assertEquals(isGeneratorSource('C:\\root\\.skmtc\\lab\\gen-thing\\src\\Value.ts'), true)
  assertEquals(isGeneratorSource('C:\\root\\gen-thing\\demo\\run.ts'), false)
  assertEquals(isGeneratorSource('C:\\root\\gen-thing\\.scripts\\generate.ts'), false)
  assertEquals(isGeneratorSource('C:\\root\\gen-thing\\src\\Value.test.ts'), false)
})

const CHECKOUT = '/home/u/.orbital/worktrees/x/repo'

Deno.test('target: a dot-directory above the lint root does not take a file out of scope', () => {
  assertEquals(isGeneratorSource(`${CHECKOUT}/gen-zod/src/Zod.ts`, CHECKOUT), true)
  assertEquals(isGeneratorSource(`${CHECKOUT}/.skmtc/lab/gen-thing/src/Value.ts`, CHECKOUT), true)
  assertEquals(
    isGeneratorSource(
      'C:\\u\\.orbital\\worktrees\\x\\repo\\gen-zod\\src\\Zod.ts',
      'C:\\u\\.orbital\\worktrees\\x\\repo'
    ),
    true
  )
})

Deno.test('target: an excluded directory below the lint root is out of scope', () => {
  assertEquals(isGeneratorSource(`${CHECKOUT}/gen-zod/.scripts/build.ts`, CHECKOUT), false)
  assertEquals(isGeneratorSource(`${CHECKOUT}/gen-zod/demo/run.ts`, CHECKOUT), false)
  assertEquals(isGeneratorSource(`${CHECKOUT}/gen-zod/src/Zod.test.ts`, CHECKOUT), false)
})

Deno.test('target: a file outside the lint root is judged by its absolute path', () => {
  assertEquals(isGeneratorSource(`${CHECKOUT}/gen-zod/src/Zod.ts`, '/home/u/elsewhere'), false)
  assertEquals(isGeneratorSource('/home/u/repo/gen-zod/src/Zod.ts', CHECKOUT), true)
  // `repo-two` starts with the text of the root but is not below it.
  assertEquals(isGeneratorSource(`${CHECKOUT}-two/gen-zod/src/Zod.ts`, CHECKOUT), false)
})

// `Deno.cwd()` is stubbed, not the folder deleted: a `Deno.chdir` here would
// move every test file that runs in parallel with this one.
Deno.test('target: a file is judged by its absolute path when the working folder was deleted', () => {
  using _cwd = stub(Deno, 'cwd', () => {
    throw new Deno.errors.NotFound('No such file or directory (os error 2)')
  })
  assertEquals(isGeneratorSource('/home/u/repo/gen-zod/src/Zod.ts'), true)
  assertEquals(isGeneratorSource(`${CHECKOUT}/gen-zod/src/Zod.ts`), false)
})
