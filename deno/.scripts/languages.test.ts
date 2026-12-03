import { assertEquals, assertThrows } from '@std/assert'
import { dirname, fromFileUrl, join } from '@std/path'
import {
  comparePullRequests,
  compareWithJsr,
  findPageProblems,
  LANGUAGES_PAGE,
  listPackageNames,
  listPullRequests,
  parseStatus,
  readLanguagePage
} from './languages.ts'

const PAGE = `# Languages and generators

## Language packages

| Language | Language package | Status |
|---|---|---|
| Go | \`@skmtc/lang-go\` | [released](https://jsr.io/@skmtc/lang-go) |
| Rust | \`@skmtc/lang-rust\` | in review [skmtc#594](https://github.com/skmtc/skmtc/pull/594) |

## Generators

| Language | Language package | Generator | Writes | Library and minimum version | Status |
|---|---|---|---|---|---|
| Go | \`@skmtc/lang-go\` | \`@skmtc/gen-go-json\` | a model for each schema | \`encoding/json\` | [released](https://jsr.io/@skmtc/gen-go-json) |
| Rust | \`@skmtc/lang-rust\` | \`@skmtc/gen-rust-serde\` | a model for each schema | serde | in review [skmtc-generators#227](https://github.com/skmtc/skmtc-generators/pull/227) |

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

// The trap: a row copied from another package keeps the JSR link of that package.
Deno.test('a released status that links another package is an error', () => {
  assertThrows(() => parseStatus('[released](https://jsr.io/@skmtc/lang-python)', 'lang-go'), Error, 'not lang-go')
})

// The trap: a version on the page goes out of date at each cascade release.
Deno.test('a released status with a version is an error', () => {
  assertThrows(
    () => parseStatus('released [0.2.7](https://jsr.io/@skmtc/lang-go@0.2.7)', 'lang-go'),
    Error,
    '`[released](https://jsr.io/@skmtc/lang-go)`'
  )
})

Deno.test('a status with none of the four forms is an error that names the forms', () => {
  assertThrows(() => parseStatus('merged', 'gen-java-http'), Error, '`not released` or `private`')
})

Deno.test('a private status reads', () => {
  assertEquals(parseStatus('private', 'gen-kotlin-jackson'), { kind: 'private' })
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

const versions = [
  { name: 'lang-go', latestVersion: '0.2.7' },
  { name: 'gen-go-json', latestVersion: '0.1.3' },
  { name: 'lang-rust', latestVersion: null },
  { name: 'gen-rust-serde', latestVersion: null }
]

Deno.test('the packages to read from JSR are each table row, one time each', () => {
  assertEquals(listPackageNames(page), ['lang-go', 'lang-rust', 'gen-go-json', 'gen-rust-serde'])
})

Deno.test('JSR and a page that agree give no problems', () => {
  const listing = [
    { name: 'lang-go', latestVersion: '0.2.7' },
    { name: 'gen-go-json', latestVersion: '0.1.3' },
    { name: 'gen-md-docs', latestVersion: '0.4.5' },
    { name: 'core', latestVersion: '0.64.3' }
  ]

  assertEquals(compareWithJsr({ page, versions, listing }), [])
})

Deno.test('a release on JSR that the page does not show is a problem, and so is an unnamed package', () => {
  const changed = [
    { name: 'lang-go', latestVersion: null },
    { name: 'gen-go-json', latestVersion: '0.1.3' },
    { name: 'lang-rust', latestVersion: '0.2.0' },
    { name: 'gen-rust-serde', latestVersion: null }
  ]
  const listing = [{ name: 'gen-swift-codable', latestVersion: '0.1.0' }]

  assertEquals(compareWithJsr({ page, versions: changed, listing }), [
    'lang-go: the page says released, and JSR has no version',
    'lang-rust: JSR has 0.2.0, and the page says in review (https://github.com/skmtc/skmtc/pull/594)',
    'gen-swift-codable: JSR has 0.1.0, and the page does not name it'
  ])
})

// The scope listing is cached for 4 hours, so the status of a named package
// comes from its own read, never from the listing.
Deno.test('a stale listing does not change the status of a named package', () => {
  const released = [
    { name: 'lang-go', latestVersion: '0.2.8' },
    { name: 'gen-go-json', latestVersion: '0.1.3' },
    { name: 'lang-rust', latestVersion: null },
    { name: 'gen-rust-serde', latestVersion: null }
  ]
  const stale = [{ name: 'lang-go', latestVersion: null }, { name: 'lang-rust', latestVersion: '0.2.0' }]

  assertEquals(compareWithJsr({ page, versions: released, listing: stale }), [])
})

Deno.test('a named package that JSR gave no data for is a problem', () => {
  assertEquals(compareWithJsr({ page, versions: versions.slice(1), listing: [] }), ['lang-go: no data from JSR'])
})

// A new release on JSR is no problem: the page names no version.
Deno.test('a later version on JSR of a released package is no problem', () => {
  const later = [
    { name: 'lang-go', latestVersion: '0.2.9' },
    { name: 'gen-go-json', latestVersion: '0.1.4' },
    { name: 'lang-rust', latestVersion: null },
    { name: 'gen-rust-serde', latestVersion: null }
  ]

  assertEquals(compareWithJsr({ page, versions: later, listing: [] }), [])
})

Deno.test('the pull requests of the page are listed one time each', () => {
  assertEquals(listPullRequests(page).map(pull => [pull.repo, pull.number]), [
    ['skmtc', 594],
    ['skmtc-generators', 227]
  ])
})

const RUST = 'https://github.com/skmtc/skmtc/pull/594'
const GENERATORS = 'https://github.com/skmtc/skmtc-generators/pull/227'

Deno.test('open pull requests that change the folder of each package give no problems', () => {
  const pulls = [
    { url: RUST, open: true, files: ['deno/lang-rust/mod.ts'] },
    { url: GENERATORS, open: true, files: ['gen-rust-serde/deno.json'] }
  ]

  assertEquals(comparePullRequests({ page, pulls }), [])
})

// The trap: a generator pull request merges, the package does not go to JSR
// (release.ts skips a package that JSR has never seen), and the row keeps
// `in review`. JSR alone cannot see it.
Deno.test('a merged pull request, or one that does not change the package, is a problem', () => {
  const pulls = [
    { url: RUST, open: false, files: [] },
    { url: GENERATORS, open: true, files: ['gen-rust-reqwest/deno.json', 'deno/gen-rust-serde/mod.ts'] }
  ]

  assertEquals(comparePullRequests({ page, pulls }), [
    'lang-rust: https://github.com/skmtc/skmtc/pull/594 is not open. Write `[released](https://jsr.io/@skmtc/lang-rust)` or `not released`',
    'gen-rust-serde: https://github.com/skmtc/skmtc-generators/pull/227 changes no file in gen-rust-serde/'
  ])
})

Deno.test('the docs page itself reads without an error', async () => {
  const path = join(dirname(fromFileUrl(import.meta.url)), '..', 'docs', LANGUAGES_PAGE)
  const real = readLanguagePage({ text: await Deno.readTextFile(path) })

  assertEquals(real.packages.length > 0 && real.generators.length > 0, true)
})
