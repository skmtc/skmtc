import { assertEquals } from '@std/assert'
import { FoldedPaths } from '@/helpers/FoldedPaths.ts'

Deno.test('FoldedPaths - two paths that differ only in case clash', () => {
  const paths = new FoldedPaths()

  assertEquals(paths.add('@/types/Foo.generated.ts'), undefined)
  assertEquals(paths.add('@/types/foo.generated.ts'), '@/types/Foo.generated.ts')
})

Deno.test('FoldedPaths - two paths that differ only in Unicode form clash', () => {
  const paths = new FoldedPaths()

  assertEquals(paths.add('@/types/Café.ts'), undefined)
  assertEquals(paths.add('@/types/Café.ts'), '@/types/Café.ts')
})

Deno.test('FoldedPaths - different paths do not clash', () => {
  const paths = new FoldedPaths()

  assertEquals(paths.add('@/types/Foo.ts'), undefined)
  assertEquals(paths.add('@/types/Bar.ts'), undefined)
})

Deno.test('FoldedPaths - paths whose hashes collide are compared, so each clash is found and no other', () => {
  const paths = new FoldedPaths(() => 7)

  assertEquals(paths.add('@/types/Foo.ts'), undefined)
  assertEquals(paths.add('@/types/Bar.ts'), undefined)
  assertEquals(paths.add('@/types/Baz.ts'), undefined)

  assertEquals(paths.add('@/types/foo.ts'), '@/types/Foo.ts')
  assertEquals(paths.add('@/types/BAZ.ts'), '@/types/Baz.ts')
  assertEquals(paths.add('@/types/bar.TS'), '@/types/Bar.ts')
})

Deno.test('FoldedPaths - find gives the path that was kept, in its spelling, and keeps nothing', () => {
  const paths = new FoldedPaths()

  assertEquals(paths.find('@/types/foo.ts'), undefined)

  paths.add('@/types/Foo.ts')

  assertEquals(paths.find('@/types/foo.ts'), '@/types/Foo.ts')
  assertEquals(paths.find('@/types/Foo.ts'), '@/types/Foo.ts')
  assertEquals(paths.find('@/types/Bar.ts'), undefined)
  // `find` kept no path, so the next one is the first of its spelling.
  assertEquals(paths.add('@/types/Bar.ts'), undefined)
})
