import { assertEquals, assertRejects, assertStringIncludes, assertThrows } from '@std/assert'
import { encodeHex } from '@std/encoding/hex'
import { join } from '@std/path'
import {
  type Build,
  type Crate,
  crates,
  describePlan,
  parseSyncArgs,
  rewriteReadme,
  sync,
  toPathDependencies,
  toSyncOrder
} from './wasm-sync.ts'

const names = (order: { name: string }[]) => order.map(crate => crate.name)

Deno.test('toSyncOrder - a crate and each crate that uses it, in dependency order', () => {
  assertEquals(names(toSyncOrder('skmtc-lint')), ['skmtc-lint'])
  assertEquals(names(toSyncOrder('skmtc-overlays')), ['skmtc-overlays', 'skmtc-convert'])
  assertEquals(names(toSyncOrder('skmtc-convert')), ['skmtc-convert'])
  assertEquals(names(toSyncOrder('skmtc-oxfmt')), ['skmtc-oxfmt'])
  assertEquals(names(toSyncOrder('all')), ['skmtc-lint', 'skmtc-overlays', 'skmtc-convert', 'skmtc-oxfmt'])
})

Deno.test('toSyncOrder - reads the dependencies from the table', () => {
  const table = crates.map((crate): Crate =>
    crate.name === 'skmtc-overlays' ? { ...crate, dependsOn: ['skmtc-lint'] } : crate
  )

  assertEquals(names(toSyncOrder('skmtc-lint', table)), ['skmtc-lint', 'skmtc-overlays', 'skmtc-convert'])
  assertEquals(names(toSyncOrder('skmtc-overlays', table)), ['skmtc-overlays', 'skmtc-convert'])
})

Deno.test('crates - each crate comes after the crates it uses', () => {
  crates.forEach((crate, index) => {
    const earlier = names(crates.slice(0, index))
    crate.dependsOn.forEach(dependency => assertEquals(earlier.includes(dependency), true))
  })
})

Deno.test('crates - the dependencies are the path dependencies of each Cargo.toml', async () => {
  for (const crate of crates) {
    const cargoToml = await Deno.readTextFile(
      new URL(`../../${crate.name}/Cargo.toml`, import.meta.url)
    )
    assertEquals(toPathDependencies(cargoToml), crate.dependsOn, crate.name)
  }
})

Deno.test('toPathDependencies - reads path dependencies on crates of the table only', () => {
  const cargoToml = [
    '[dependencies]',
    'skmtc-lint = { path = "../skmtc-lint", default-features = false }',
    'other = { path = "../other" }',
    'regress = { version = "0.12.0" }'
  ].join('\n')

  assertEquals(toPathDependencies(cargoToml), ['skmtc-lint'])
})

const readme = [
  '# The linter',
  '',
  '- Rust: 1.100.0',
  '- Size: 1,954,982 bytes',
  `- SHA-256: \`${'a'.repeat(64)}\``,
  '',
  'The size and the sum above.'
].join('\n')

Deno.test('rewriteReadme - writes the new size and sum, and returns the old ones', () => {
  const result = rewriteReadme(readme, { size: 770215, sha256: 'b'.repeat(64) })

  assertEquals(result.before, { size: '1,954,982', sha256: 'a'.repeat(64) })
  assertEquals(
    result.text,
    [
      '# The linter',
      '',
      '- Rust: 1.100.0',
      '- Size: 770,215 bytes',
      `- SHA-256: \`${'b'.repeat(64)}\``,
      '',
      'The size and the sum above.'
    ].join('\n')
  )
})

Deno.test('rewriteReadme - throws when a line is missing or there twice', () => {
  const facts = { size: 1, sha256: 'b'.repeat(64) }

  assertThrows(
    () => rewriteReadme(readme.replace('- Size: ', '- Bytes: '), facts),
    Error,
    'found 0'
  )
  assertThrows(
    () => rewriteReadme(`${readme}\n- Size: 5 bytes`, facts),
    Error,
    '"- Size:" line in the README, found 2'
  )
  assertThrows(
    () => rewriteReadme(readme.replace('- SHA-256: `', '- SHA-256: '), facts),
    Error,
    '"- SHA-256:" line in the README, found 0'
  )
})

Deno.test('rewriteReadme - the READMEs each have one size line and one sum line', async () => {
  for (const crate of crates) {
    const text = await Deno.readTextFile(new URL(`../../${crate.packageDir}/README.md`, import.meta.url))
    rewriteReadme(text, { size: 1, sha256: '0'.repeat(64) })
  }
})

Deno.test('parseSyncArgs - a crate or all, and --dry-run; rejects the rest', () => {
  assertEquals(parseSyncArgs(['skmtc-lint']), { target: 'skmtc-lint', dryRun: false })
  assertEquals(parseSyncArgs(['all', '--dry-run']), { target: 'all', dryRun: true })
  assertEquals(parseSyncArgs(['--dry-run', 'skmtc-convert']), {
    target: 'skmtc-convert',
    dryRun: true
  })
  assertThrows(() => parseSyncArgs([]), Error, 'Usage')
  assertThrows(() => parseSyncArgs(['skmtc-lint', 'skmtc-convert']), Error, 'Usage')
  assertThrows(() => parseSyncArgs(['lint']), Error, 'Unknown crate: lint')
  assertThrows(() => parseSyncArgs(['skmtc-lint', '--force']), Error, 'Unknown flag: --force')
})

/** A copy of the layout of the repository in a temp folder: crates and CLI folders. */
const toFakeRepo = async (readmeOf: (crate: Crate) => string = () => readme) => {
  const root = await Deno.makeTempDir()

  for (const crate of crates) {
    await Deno.mkdir(join(root, crate.name), { recursive: true })
    await Deno.mkdir(join(root, crate.packageDir), { recursive: true })
    await Deno.writeTextFile(join(root, crate.packageDir, 'README.md'), readmeOf(crate))
    await Deno.writeFile(join(root, crate.packageDir, crate.wasm), new Uint8Array([0]))
  }

  await Deno.writeTextFile(join(root, 'skmtc-lint', 'THIRD_PARTY_NOTICES.md'), 'new notices')
  await Deno.writeTextFile(join(root, 'skmtc-oxfmt', 'THIRD_PARTY_NOTICES.md'), 'new notices')
  await Deno.writeTextFile(join(root, 'deno/cli/lint', 'THIRD_PARTY_NOTICES.md'), 'old notices')

  return root
}

const fakeBuild: Build = crate => Promise.resolve(new TextEncoder().encode(`build of ${crate.name}`))

const sha256 = async (text: string) =>
  encodeHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

Deno.test('sync - writes each build, its README and the notices', async () => {
  const root = await toFakeRepo()
  const built: string[] = []

  const report = await sync(toSyncOrder('skmtc-overlays'), {
    root,
    build: (crate, at) => {
      built.push(`${crate.name} in ${at}`)
      return fakeBuild(crate, at)
    }
  })

  assertEquals(built, [`skmtc-overlays in ${root}`, `skmtc-convert in ${root}`])
  assertEquals(
    await Deno.readTextFile(join(root, 'deno/cli/convert/skmtc_convert.wasm')),
    'build of skmtc-convert'
  )
  const convertReadme = await Deno.readTextFile(join(root, 'deno/cli/convert/README.md'))
  assertStringIncludes(convertReadme, '- Size: 22 bytes')
  assertStringIncludes(convertReadme, `- SHA-256: \`${await sha256('build of skmtc-convert')}\``)
  assertEquals(await Deno.readTextFile(join(root, 'deno/cli/lint/README.md')), readme)
  assertStringIncludes(report.join('\n'), 'skmtc-overlays: new build')

  const lintRoot = await toFakeRepo()
  const lintReport = await sync(toSyncOrder('skmtc-lint'), { root: lintRoot, build: fakeBuild })
  assertEquals(
    await Deno.readTextFile(join(lintRoot, 'deno/cli/lint/THIRD_PARTY_NOTICES.md')),
    'new notices'
  )
  assertStringIncludes(lintReport.join('\n'), 'deno/cli/lint/THIRD_PARTY_NOTICES.md: updated')

  await Deno.remove(root, { recursive: true })
  await Deno.remove(lintRoot, { recursive: true })
})

Deno.test('sync - writes nothing when a build fails or a README lacks its lines', async () => {
  const root = await toFakeRepo(crate =>
    crate.name === 'skmtc-convert' ? readme.replace('- Size: ', '- Bytes: ') : readme
  )

  await assertRejects(
    () => sync(toSyncOrder('all'), { root, build: fakeBuild }),
    Error,
    '"- Size:" line in the README, found 0'
  )
  await assertRejects(
    () =>
      sync(toSyncOrder('all'), {
        root,
        build: crate =>
          crate.name === 'skmtc-convert'
            ? Promise.reject(new Error('skmtc-convert/build-wasm.sh failed'))
            : fakeBuild(crate, root)
      }),
    Error,
    'build-wasm.sh failed'
  )

  for (const crate of crates) {
    assertEquals(await Deno.readFile(join(root, crate.packageDir, crate.wasm)), new Uint8Array([0]))
  }
  assertEquals(await Deno.readTextFile(join(root, 'deno/cli/lint/README.md')), readme)
  assertEquals(
    await Deno.readTextFile(join(root, 'deno/cli/lint/THIRD_PARTY_NOTICES.md')),
    'old notices'
  )

  await Deno.remove(root, { recursive: true })
})

Deno.test('describePlan - names the notices of the crates that have them', () => {
  const plan = describePlan(toSyncOrder('all')).join('\n')

  assertEquals(plan.includes('skmtc-lint/THIRD_PARTY_NOTICES.md -> deno/cli/lint/THIRD_PARTY_NOTICES.md'), true)
  assertEquals(plan.match(/THIRD_PARTY_NOTICES/g)?.length, 4)
  assertEquals(plan.match(/build-wasm\.sh/g)?.length, 4)
})
