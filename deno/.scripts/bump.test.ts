import { assertEquals, assertThrows } from '@std/assert'
import { parseBumpArgs, planBump } from './bump.ts'
import { incrementVersion, planRelease, type WorkspacePackage } from './release.ts'

Deno.test('incrementVersion - bumps the requested component, zeroing below it', () => {
  assertEquals(incrementVersion('0.20.0', 'patch'), '0.20.1')
  assertEquals(incrementVersion('0.20.5', 'minor'), '0.21.0')
  assertEquals(incrementVersion('1.2.3', 'major'), '2.0.0')
  assertThrows(() => incrementVersion('0.6', 'patch'), Error, 'x.y.z')
  assertThrows(() => incrementVersion('0.6', 'minor'), Error, 'x.y.z')
})

Deno.test('parseBumpArgs - tokens, level flag, dry-run; rejects unknown flags', () => {
  assertEquals(parseBumpArgs(['core']), { tokens: ['core'], level: 'patch', dryRun: false })
  assertEquals(parseBumpArgs(['cli', 'core', '--minor']), {
    tokens: ['cli', 'core'],
    level: 'minor',
    dryRun: false
  })
  assertEquals(parseBumpArgs(['core', '--major', '--dry-run']), {
    tokens: ['core'],
    level: 'major',
    dryRun: true
  })
  assertThrows(() => parseBumpArgs(['--minor']), Error, 'Usage')
  assertThrows(() => parseBumpArgs(['core', '--bogus']), Error, 'Unknown flag')
})

/** Build a WorkspacePackage; deps are derived from its @skmtc/* imports. */
const wp = (
  name: string,
  version: string,
  imports: Record<string, string> = {}
): WorkspacePackage => ({
  name,
  version,
  dir: `/${name}`,
  imports,
  deps: [
    ...new Set(
      Object.values(imports)
        .map(v => v.match(/^jsr:(@skmtc\/[^@/\s]+)@/)?.[1])
        .filter((d): d is string => d !== undefined)
    )
  ]
})

Deno.test('planBump - a minor of a 0.x dependency cascades a minor + repin to every dependent', () => {
  const packages = [
    wp('@skmtc/core', '0.6.3'),
    wp('@skmtc/worker', '0.3.2', { '@skmtc/core': 'jsr:@skmtc/core@0.6.3' }),
    wp('@skmtc/cli', '0.3.4', {
      '@skmtc/core': 'jsr:@skmtc/core@0.6.3',
      '@skmtc/worker': 'jsr:@skmtc/worker@0.3.2',
      '@skmtc/worker/types': 'jsr:@skmtc/worker@0.3.2/types'
    })
  ]
  const plan = planBump(packages, new Map([['@skmtc/core', 'minor']]))

  // core: explicit minor bump.
  assertEquals(plan.get('@skmtc/core')?.version, '0.7.0')
  // worker: cascade minor + core pin rewritten to the new 0.7.0.
  assertEquals(plan.get('@skmtc/worker')?.version, '0.4.0')
  assertEquals(plan.get('@skmtc/worker')?.imports['@skmtc/core'], 'jsr:@skmtc/core@^0.7.0')
  // cli: one cascade minor + repins core AND worker (to its *cascaded* 0.4.0).
  assertEquals(plan.get('@skmtc/cli')?.version, '0.4.0')
  assertEquals(plan.get('@skmtc/cli')?.imports['@skmtc/core'], 'jsr:@skmtc/core@^0.7.0')
  assertEquals(plan.get('@skmtc/cli')?.imports['@skmtc/worker'], 'jsr:@skmtc/worker@^0.4.0')
  assertEquals(
    plan.get('@skmtc/cli')?.imports['@skmtc/worker/types'],
    'jsr:@skmtc/worker@^0.4.0/types'
  )
})

/** core → lang-typescript → cli, where cli does not name core itself. */
const chain = (cliVersion = '0.24.1'): WorkspacePackage[] => [
  wp('@skmtc/core', '0.84.0'),
  wp('@skmtc/lang-typescript', '0.20.21', { '@skmtc/core': 'jsr:@skmtc/core@^0.84.0' }),
  wp('@skmtc/cli', cliVersion, {
    '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@^0.20.21'
  })
]

/** The version of each planned package, by name. */
const toVersions = (plan: ReadonlyMap<string, { version: string }>): Record<string, string> =>
  Object.fromEntries([...plan].map(([name, { version }]) => [name, version]))

Deno.test('planBump - a breaking bump reaches a dependent of a dependent', () => {
  assertEquals(toVersions(planBump(chain(), new Map([['@skmtc/core', 'minor']]))), {
    '@skmtc/core': '0.85.0',
    '@skmtc/lang-typescript': '0.21.0',
    '@skmtc/cli': '0.25.0'
  })
})

Deno.test('planBump - a patch stays a patch through the whole chain', () => {
  assertEquals(toVersions(planBump(chain(), new Map([['@skmtc/core', 'patch']]))), {
    '@skmtc/core': '0.84.1',
    '@skmtc/lang-typescript': '0.20.22',
    '@skmtc/cli': '0.24.2'
  })
})

Deno.test('planBump - a dependent at 1.0 or later gets a major for a breaking dependency', () => {
  assertEquals(
    planBump(chain('1.4.2'), new Map([['@skmtc/core', 'minor']])).get('@skmtc/cli')?.version,
    '2.0.0'
  )
})

Deno.test('planBump - a minor of a dependency at 1.0 or later cascades a patch, a major a breaking bump', () => {
  const packages = [
    wp('@skmtc/core', '1.2.0'),
    wp('@skmtc/cli', '0.3.4', { '@skmtc/core': 'jsr:@skmtc/core@^1.2.0' })
  ]
  const toCliVersion = (level: 'minor' | 'major') =>
    planBump(packages, new Map([['@skmtc/core', level]])).get('@skmtc/cli')?.version

  assertEquals(toCliVersion('minor'), '0.3.5')
  assertEquals(toCliVersion('major'), '0.4.0')
})

Deno.test('planBump - a private dependent follows the same rule', () => {
  const packages = [
    wp('@skmtc/core', '0.84.0'),
    { ...wp('@skmtc/mcp', '0.1.4', { '@skmtc/core': 'jsr:@skmtc/core@^0.84.0' }), private: true }
  ]
  assertEquals(
    planBump(packages, new Map([['@skmtc/core', 'minor']])).get('@skmtc/mcp')?.version,
    '0.2.0'
  )
})

Deno.test('planBump - a dependent named with a smaller bump gets the breaking one', () => {
  const plan = planBump(
    chain(),
    new Map([
      ['@skmtc/core', 'minor'],
      ['@skmtc/lang-typescript', 'patch']
    ])
  )
  assertEquals(plan.get('@skmtc/lang-typescript')?.version, '0.21.0')
})

Deno.test('planBump then planRelease - release publishes the bumped versions and bumps nothing again', () => {
  const packages = chain()
  const published = new Set(packages.map(p => `${p.name}@${p.version}`))
  const bumped = planBump(packages, new Map([['@skmtc/core', 'minor']]))
  const merged = packages.map(pkg => ({ ...pkg, ...bumped.get(pkg.name) }))

  assertEquals(planRelease(merged, published), bumped)
  // The same holds for a re-run after core went up and the next publish failed.
  const rerun = planRelease(merged, new Set([...published, '@skmtc/core@0.85.0']))
  assertEquals(toVersions(rerun), {
    '@skmtc/lang-typescript': '0.21.0',
    '@skmtc/cli': '0.25.0'
  })
})

Deno.test('planBump - a patch bump moves every range lower bound to the new version', () => {
  const packages = [
    wp('@skmtc/core', '0.29.0'),
    wp('@skmtc/worker', '0.3.56', { '@skmtc/core': 'jsr:@skmtc/core@^0.29.0' }),
    wp('@skmtc/cli', '0.9.50', {
      '@skmtc/core': 'jsr:@skmtc/core@^0.29.0',
      '@skmtc/worker': 'jsr:@skmtc/worker@^0.3.56',
      '@skmtc/worker/types': 'jsr:@skmtc/worker@^0.3.56/types'
    })
  ]
  const plan = planBump(packages, new Map([['@skmtc/core', 'patch']]))

  assertEquals(plan.get('@skmtc/core')?.version, '0.29.1')
  assertEquals(plan.get('@skmtc/worker')?.imports['@skmtc/core'], 'jsr:@skmtc/core@^0.29.1')
  assertEquals(plan.get('@skmtc/cli')?.imports['@skmtc/core'], 'jsr:@skmtc/core@^0.29.1')
  assertEquals(plan.get('@skmtc/cli')?.imports['@skmtc/worker'], 'jsr:@skmtc/worker@^0.3.57')
  assertEquals(
    plan.get('@skmtc/cli')?.imports['@skmtc/worker/types'],
    'jsr:@skmtc/worker@^0.3.57/types'
  )
})

Deno.test('planBump - an explicitly named dependent keeps its larger bump', () => {
  const packages = [
    wp('@skmtc/core', '0.6.3'),
    wp('@skmtc/cli', '0.3.4', { '@skmtc/core': 'jsr:@skmtc/core@0.6.3' })
  ]
  const plan = planBump(
    packages,
    new Map([
      ['@skmtc/core', 'minor'],
      ['@skmtc/cli', 'major']
    ])
  )

  assertEquals(plan.get('@skmtc/core')?.version, '0.7.0')
  // cli is named with --major: 1.0.0, NOT a cascade minor of 0.3.4.
  assertEquals(plan.get('@skmtc/cli')?.version, '1.0.0')
  assertEquals(plan.get('@skmtc/cli')?.imports['@skmtc/core'], 'jsr:@skmtc/core@^0.7.0')
})

Deno.test('planBump - bumping a leaf with no dependents changes only that package', () => {
  const packages = [
    wp('@skmtc/core', '0.6.3'),
    wp('@skmtc/cli', '0.3.4', { '@skmtc/core': 'jsr:@skmtc/core@0.6.3' })
  ]
  // core does not depend on cli, so nothing cascades.
  const plan = planBump(packages, new Map([['@skmtc/cli', 'patch']]))

  assertEquals(plan.size, 1)
  assertEquals(plan.get('@skmtc/cli')?.version, '0.3.5')
  assertEquals(plan.has('@skmtc/core'), false)
})
