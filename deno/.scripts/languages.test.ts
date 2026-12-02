import { assertEquals, assertThrows } from '@std/assert'
import { dirname, fromFileUrl, join } from '@std/path'
import { compareWithJsr, findPageProblems, LANGUAGES_PAGE, parseStatus, readLanguagePage } from './languages.ts'

const PAGE = `# Languages and generators

## Language packages

| Language | Language package | Status |
|---|---|---|
| Go | \`@skmtc/lang-go\` | released [0.2.7](https://jsr.io/@skmtc/lang-go@0.2.7) |
| Rust | \`@skmtc/lang-rust\` | in review [skmtc#594](https://github.com/skmtc/skmtc/pull/594) |

## Generators

| Language | Language package | Generator | Writes | Library and minimum version | Status |
|---|---|---|---|---|---|
| Go | \`@skmtc/lang-go\` | \`@skmtc/gen-go-json\` | a model for each schema | \`encoding/json\` | released [0.1.3](https://jsr.io/@skmtc/gen-go-json@0.1.3) |
| Rust | \`@skmtc/lang-rust\` | \`@skmtc/gen-rust-serde\` | a model for each schema | serde | not released |

## Packages of each language

### Go

- [\`@skmtc/lang-go\`](https://jsr.io/@skmtc/lang-go)
- [\`@skmtc/gen-go-json\`](https://jsr.io/@skmtc/gen-go-json)
- Skill: [\`skmtc-lang-go\`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-go/SKILL.md)

### Rust

- [\`@skmtc/lang-rust\`](https://github.com/skmtc/skmtc/blob/feat/lang8-rust/deno/lang-rust/README.md)
- [\`@skmtc/gen-rust-serde\`](https://github.com/skmtc/skmtc-generators/blob/main/gen-rust-serde/README.md)

## Packages not in the tables

- \`@skmtc/gen-md-docs\` writes Markdown.
`

const page = readLanguagePage({ text: PAGE })

Deno.test('the page reads into package rows, generator rows, section links and other packages', () => {
  assertEquals(page.packages.map(row => [row.name, row.language, row.status.kind]), [
    ['lang-go', 'Go', 'released'],
    ['lang-rust', 'Rust', 'in-review']
  ])
  assertEquals(page.generators.map(row => row.name), ['gen-go-json', 'gen-rust-serde'])
  assertEquals(page.sections.get('Go')?.length, 3)
  assertEquals(page.others, ['gen-md-docs'])
})

Deno.test('a page that agrees with itself has no problems', () => {
  assertEquals(findPageProblems({ page, workspacePackages: ['lang-go'], skills: ['skmtc-lang-go'] }), [])
})

// The trap: the version in the text and the version in the link drift apart
// when one of them is edited.
Deno.test('a released status whose link names another version is an error', () => {
  assertThrows(
    () => parseStatus('released [0.2.8](https://jsr.io/@skmtc/lang-go@0.2.7)', 'lang-go'),
    Error,
    'not lang-go@0.2.8'
  )
})

Deno.test('a status with none of the three forms is an error that names the forms', () => {
  assertThrows(() => parseStatus('merged', 'gen-java-http'), Error, '`not released`')
})

Deno.test('an in-review link to another pull request than its label is an error', () => {
  assertThrows(
    () => parseStatus('in review [skmtc#594](https://github.com/skmtc/skmtc/pull/595)', 'lang-rust'),
    Error,
    'the status is'
  )
})

Deno.test('a workspace language package without a row is a problem', () => {
  assertEquals(findPageProblems({ page, workspacePackages: ['lang-go', 'lang-swift'], skills: ['skmtc-lang-go'] }), [
    'lang-swift is in the workspace and not in the table of language packages'
  ])
})

// The trap: a package released after the page was written keeps its GitHub
// README link, which points at a branch that is deleted after the merge.
Deno.test('a released package with a GitHub README link is a problem', () => {
  const moved = readLanguagePage({
    text: PAGE.replace('[`@skmtc/gen-go-json`](https://jsr.io/@skmtc/gen-go-json)', '[`@skmtc/gen-go-json`](https://github.com/skmtc/skmtc-generators/blob/main/gen-go-json/README.md)')
  })

  assertEquals(findPageProblems({ page: moved, workspacePackages: [], skills: ['skmtc-lang-go'] }), [
    '### Go does not link the README of gen-go-json on JSR: https://jsr.io/@skmtc/gen-go-json'
  ])
})

Deno.test('a skill on disk that its section does not link is a problem, and so is a link to no skill', () => {
  assertEquals(
    findPageProblems({ page, workspacePackages: [], skills: ['skmtc-lang-rust'] }),
    [
      '### Go links skmtc-lang-go, which is not in docs/skills',
      '### Rust does not link the skill skmtc-lang-rust: https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-rust/SKILL.md'
    ]
  )
})

Deno.test('JSR and a page that agree give no problems', () => {
  const listing = [
    { name: 'lang-go', latestVersion: '0.2.7' },
    { name: 'gen-go-json', latestVersion: '0.1.3' },
    { name: 'lang-rust', latestVersion: null },
    { name: 'gen-md-docs', latestVersion: '0.4.5' },
    { name: 'core', latestVersion: '0.64.3' }
  ]

  assertEquals(compareWithJsr({ page, listing }), [])
})

Deno.test('a release on JSR that the page does not show is a problem, and so is an unnamed package', () => {
  const listing = [
    { name: 'lang-go', latestVersion: '0.2.8' },
    { name: 'gen-go-json', latestVersion: '0.1.3' },
    { name: 'lang-rust', latestVersion: '0.2.0' },
    { name: 'gen-swift-codable', latestVersion: '0.1.0' }
  ]

  assertEquals(compareWithJsr({ page, listing }), [
    'lang-go: JSR has 0.2.8, and the page says released 0.2.7',
    'lang-rust: JSR has 0.2.0, and the page says in review (https://github.com/skmtc/skmtc/pull/594)',
    'gen-swift-codable: JSR has 0.1.0, and the page does not name it'
  ])
})

Deno.test('the docs page itself reads without an error', async () => {
  const path = join(dirname(fromFileUrl(import.meta.url)), '..', 'docs', LANGUAGES_PAGE)
  const real = readLanguagePage({ text: await Deno.readTextFile(path) })

  assertEquals(real.packages.length > 0 && real.generators.length > 0, true)
})
