import { assertEquals, assertThrows } from '@std/assert'
import {
  isShippedChange,
  parseVersionCheckArgs,
  type RangeCheckPackage,
  toRangeProblems,
  toVersionProblems,
  type VersionCheckPackage
} from './version-check.ts'

const core: VersionCheckPackage = { name: '@skmtc/core', version: '0.32.2', directory: 'core' }
const langGo: VersionCheckPackage = {
  name: '@skmtc/lang-go',
  version: '0.1.0',
  directory: 'lang-go',
  private: true
}

const problemsFor = (
  changedFiles: string[],
  options: { baseVersion?: string; published?: string[]; packages?: VersionCheckPackage[] } = {}
): string[] =>
  toVersionProblems({
    packages: options.packages ?? [core],
    changedFiles,
    baseVersions: new Map(
      options.baseVersion === undefined ? [] : [['@skmtc/core', options.baseVersion]]
    ),
    published: new Set(options.published ?? [])
  })

Deno.test('toVersionProblems - a changed package at the base version fails and names the bump', () => {
  assertEquals(problemsFor(['core/src/parse.ts', 'core/deno.json'], { baseVersion: '0.32.2' }), [
    "@skmtc/core: files changed but version 0.32.2 equals the base's; run `deno task bump core`"
  ])
})

Deno.test('toVersionProblems - a changed package below the base version fails and names the bump', () => {
  assertEquals(problemsFor(['core/src/parse.ts', 'core/deno.json'], { baseVersion: '0.33.0' }), [
    "@skmtc/core: version 0.32.2 is lower than the base's 0.33.0; run `deno task bump core`"
  ])
})

Deno.test('toVersionProblems - a version below the base is reported before one already on JSR', () => {
  assertEquals(
    problemsFor(['core/src/parse.ts'], {
      baseVersion: '0.33.0',
      published: ['@skmtc/core@0.32.2', '@skmtc/core@0.33.0']
    }),
    ["@skmtc/core: version 0.32.2 is lower than the base's 0.33.0; run `deno task bump core`"]
  )
})

Deno.test('toVersionProblems - a version equal to the base gives the equals message, not the lower one', () => {
  assertEquals(
    problemsFor(['core/src/parse.ts'], {
      baseVersion: '0.32.2',
      published: ['@skmtc/core@0.32.2']
    }),
    ["@skmtc/core: files changed but version 0.32.2 equals the base's; run `deno task bump core`"]
  )
})

Deno.test('toVersionProblems - a version above the base that is not on JSR passes', () => {
  assertEquals(problemsFor(['core/src/parse.ts'], { baseVersion: '0.32.1' }), [])
})

Deno.test('toVersionProblems - a bumped version already on JSR fails', () => {
  assertEquals(
    problemsFor(['core/src/parse.ts'], {
      baseVersion: '0.32.1',
      published: ['@skmtc/core@0.32.1', '@skmtc/core@0.32.2']
    }),
    ['@skmtc/core: version 0.32.2 is already published on JSR; run `deno task bump core`']
  )
})

Deno.test('toVersionProblems - a fresh bump passes', () => {
  assertEquals(
    problemsFor(['core/src/parse.ts', 'core/deno.json'], {
      baseVersion: '0.32.1',
      published: ['@skmtc/core@0.32.1']
    }),
    []
  )
})

Deno.test('toVersionProblems - a package the base does not have passes when unpublished', () => {
  assertEquals(problemsFor(['core/mod.ts']), [])
})

Deno.test('toVersionProblems - test-only changes pass without a bump', () => {
  assertEquals(
    problemsFor(
      [
        'core/src/parse.test.ts',
        'core/src/view.test.tsx',
        'core/test/fixtures/petstore.json',
        'core/src/tests/helper.ts'
      ],
      { baseVersion: '0.32.2', published: ['@skmtc/core@0.32.2'] }
    ),
    []
  )
})

Deno.test('toVersionProblems - a deno.json-only change (cascade bump) passes', () => {
  assertEquals(
    problemsFor(['core/deno.json'], { baseVersion: '0.32.2', published: ['@skmtc/core@0.32.2'] }),
    []
  )
})

Deno.test('toVersionProblems - a private package passes without a bump', () => {
  assertEquals(
    toVersionProblems({
      packages: [langGo],
      changedFiles: ['lang-go/src/mod.ts'],
      baseVersions: new Map([['@skmtc/lang-go', '0.1.0']]),
      published: new Set()
    }),
    []
  )
})

Deno.test('toVersionProblems - changes outside the package do not count', () => {
  assertEquals(
    problemsFor(['core-extra/mod.ts', 'docs/guide.md', 'deno.lock'], {
      baseVersion: '0.32.2',
      published: ['@skmtc/core@0.32.2']
    }),
    []
  )
})

Deno.test('isShippedChange - README, docs and nested deno.json count; root deno.json and tests do not', () => {
  assertEquals(isShippedChange('core', 'core/README.md'), true)
  assertEquals(isShippedChange('core', 'core/docs/guide.md'), true)
  assertEquals(isShippedChange('core', 'core/fixtures/deno.json'), true)
  assertEquals(isShippedChange('core', 'core/src/testing.ts'), true)
  assertEquals(isShippedChange('core', 'core/deno.json'), false)
  assertEquals(isShippedChange('core', 'core/test/mod.ts'), false)
  assertEquals(isShippedChange('core', 'core/src/a.test.ts'), false)
  assertEquals(isShippedChange('core', 'core/src/a.test.tsx'), false)
  assertEquals(isShippedChange('core', 'corex/mod.ts'), false)
})

Deno.test('parseVersionCheckArgs - requires exactly --base <ref>', () => {
  assertEquals(parseVersionCheckArgs(['--base', 'origin/main']), { base: 'origin/main' })
  assertThrows(() => parseVersionCheckArgs([]), Error, 'Usage')
  assertThrows(() => parseVersionCheckArgs(['--base']), Error, 'Usage')
  assertThrows(() => parseVersionCheckArgs(['--base', '--other']), Error, 'Usage')
  assertThrows(() => parseVersionCheckArgs(['--base', 'main', 'extra']), Error, 'Usage')
})

const rangePackage = (
  directory: string,
  version: string,
  imports: Record<string, string> = {}
): RangeCheckPackage => ({ name: `@skmtc/${directory}`, directory, version, imports })

const rangeProblemsFor = (base: RangeCheckPackage[], head: RangeCheckPackage[]): string[] =>
  toRangeProblems({ packages: head, basePackages: new Map(base.map(pkg => [pkg.name, pkg])) })

const coreRange = (range: string): Record<string, string> => ({
  '@skmtc/core': `jsr:@skmtc/core@${range}`,
  '@skmtc/core/types': `jsr:@skmtc/core@${range}/types`
})

Deno.test('toRangeProblems - a patch with a range on a new breaking line fails and names the bump', () => {
  assertEquals(
    rangeProblemsFor(
      [
        rangePackage('core', '0.84.0'),
        rangePackage('format', '0.1.6', coreRange('^0.84.0')),
        rangePackage('worker', '0.3.160', coreRange('^0.84.0')),
        rangePackage('site', '1.2.0', coreRange('^0.84.0'))
      ],
      [
        rangePackage('core', '0.85.0'),
        rangePackage('format', '0.1.7', coreRange('^0.85.0')),
        rangePackage('worker', '0.3.161', coreRange('^0.85.0')),
        rangePackage('site', '1.3.0', coreRange('^0.85.0'))
      ]
    ),
    [
      '@skmtc/format: range of @skmtc/core moved from ^0.84.0 to ^0.85.0, a breaking change, but the version moved only from 0.1.6 to 0.1.7; run `deno task bump format worker --minor`',
      '@skmtc/worker: range of @skmtc/core moved from ^0.84.0 to ^0.85.0, a breaking change, but the version moved only from 0.3.160 to 0.3.161; run `deno task bump format worker --minor`',
      '@skmtc/site: range of @skmtc/core moved from ^0.84.0 to ^0.85.0, a breaking change, but the version moved only from 1.2.0 to 1.3.0; run `deno task bump site --major`'
    ]
  )
})

Deno.test('toRangeProblems - a breaking bump, a patch range and a new dependency pass', () => {
  const base = [
    rangePackage('core', '0.84.0'),
    rangePackage('format', '0.1.6', coreRange('^0.84.0')),
    rangePackage('lint-plugin', '0.1.5')
  ]
  assertEquals(
    rangeProblemsFor(base, [
      rangePackage('core', '0.85.0'),
      rangePackage('format', '0.2.0', coreRange('^0.85.0')),
      rangePackage('lint-plugin', '0.1.6', coreRange('^0.85.0')),
      rangePackage('worker', '0.1.0', coreRange('^0.85.0'))
    ]),
    []
  )
  assertEquals(
    rangeProblemsFor(base, [
      rangePackage('core', '0.84.1'),
      rangePackage('format', '0.1.7', coreRange('^0.84.1'))
    ]),
    []
  )
})
