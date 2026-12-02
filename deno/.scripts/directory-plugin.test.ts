import { assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import { rewriteCodeLinks, toPlainFrontmatter } from './directory-plugin.ts'

Deno.test('toPlainFrontmatter keeps only name and a one-line description', () => {
  const text = [
    '---',
    'name: skmtc-generator',
    'version: 0.17.6',
    'description: >',
    '  Write and edit',
    '  generators.',
    'metadata:',
    '  describes:',
    "    '@skmtc/core': '0.64'",
    '---',
    '# Body',
    '',
  ].join('\n')

  assertEquals(
    toPlainFrontmatter({ path: 'SKILL.md', text }),
    '---\nname: skmtc-generator\ndescription: "Write and edit generators."\n---\n# Body\n',
  )
})

Deno.test('toPlainFrontmatter fails without a description', () => {
  assertThrows(
    () =>
      toPlainFrontmatter({
        path: 'SKILL.md',
        text: '---\nname: x\n---\nbody\n',
      }),
    Error,
    'needs a text name and description',
  )
})

Deno.test('rewriteCodeLinks fails when a rewrite finds no text', () => {
  assertThrows(
    () => rewriteCodeLinks(new Map([['a.md', 'nothing here']])),
    Error,
    'update REWRITES',
  )
})

Deno.test('rewriteCodeLinks points the complexity script at GitHub', () => {
  const files = new Map([
    [
      'a.md',
      'deno run <this skill>/scripts/complexity.ts src and `scripts/complexity.ts` in this skill',
    ],
    [
      'b.md',
      '`skeleton/` in this skill (`../skeleton/` from this file) and `skeleton/` in this skill.',
    ],
    [
      'c.md',
      '**Copy** `skeleton/` to your package location, see `skeleton/src/`',
    ],
  ])

  const rewritten = rewriteCodeLinks(files)

  assertStringIncludes(
    rewritten.get('a.md') ?? '',
    'https://raw.githubusercontent.com/skmtc/skmtc/main/deno/docs/skills/skmtc-generator/scripts/complexity.ts',
  )
  assertEquals((rewritten.get('b.md') ?? '').includes('../skeleton/'), false)
})
