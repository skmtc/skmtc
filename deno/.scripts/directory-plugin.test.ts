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

Deno.test('rewriteCodeLinks leaves no command that runs the complexity script', () => {
  const files = new Map([
    ['a.md', '`scripts/complexity.ts` in this skill'],
    [
      'finish.md',
      [
        '## 1. Measure',
        '',
        '```',
        'deno run --allow-read --allow-env <this skill>/scripts/complexity.ts <generator>/src',
        '```',
        '',
        'Run the script too: it gives the numbers for your report, it',
        'lists the functions outside a class, and it works with an older plugin.',
      ].join('\n'),
    ],
    [
      'SKILL.md',
      '3. **Measure.**\n   `deno run --allow-read --allow-env <this skill>/scripts/complexity.ts <generator>/src`.\n   Read the two ends together: the functions over the limit, and the\n   classes that render nothing and hold one value or none.',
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

  for (const text of rewritten.values()) {
    assertEquals(text.includes('deno run'), false)
    assertEquals(text.includes('<this skill>'), false)
    assertEquals(text.includes('Run the script'), false)
  }
  assertStringIncludes(rewritten.get('finish.md') ?? '', 'deno lint <generator>/src')
  assertStringIncludes(rewritten.get('SKILL.md') ?? '', '`skmtc/complexity` rule')
  assertEquals((rewritten.get('b.md') ?? '').includes('../skeleton/'), false)
})
