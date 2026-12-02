#!/usr/bin/env -S deno run --allow-read --allow-write --allow-run
/**
 * Wasm sync: put a new container build of a Rust crate into the CLI.
 *
 * The CLI ships three wasm modules, each a build of a crate at the root of
 * the repository. A crate also changes the build of each crate that uses it,
 * so a sync of a crate also builds the crates that depend on it:
 *
 *   skmtc-lint      -> skmtc-lint, skmtc-overlays, skmtc-convert
 *   skmtc-overlays  -> skmtc-overlays, skmtc-convert
 *   skmtc-convert   -> skmtc-convert
 *
 * For each crate the script runs `<crate>/build-wasm.sh` (Docker, minutes),
 * copies `<crate>/target/wasm-out/<name>.wasm` to the folder of the CLI, and
 * writes the new size and SHA-256 into the README.md of that folder. For
 * skmtc-lint it also copies THIRD_PARTY_NOTICES.md. It runs all the builds
 * first and writes files only when each build succeeded and each README has
 * its size and sum lines, so a failure leaves the CLI as it was.
 *
 * Usage (from deno/):
 *   deno task wasm-sync skmtc-lint
 *   deno task wasm-sync all
 *   deno task wasm-sync skmtc-convert --dry-run   # print the plan, run nothing
 *
 * Then run the tests that the README of each CLI folder names.
 */

import { encodeHex } from '@std/encoding/hex'
import { fromFileUrl, join } from '@std/path'

export type CrateName = 'skmtc-lint' | 'skmtc-overlays' | 'skmtc-convert'

export type Crate = {
  name: CrateName
  /** The crates of this repository that this crate uses (path dependencies). */
  dependsOn: CrateName[]
  /** The file name of the build: `skmtc_lint.wasm`. */
  wasm: string
  /** The folder of the CLI that ships the build, relative to the repository root. */
  cliDir: string
  /** Files that are copied from the crate to the CLI folder with the build. */
  extraFiles: string[]
}

/** In dependency order: a crate comes after each crate that it uses. */
export const crates: Crate[] = [
  {
    name: 'skmtc-lint',
    dependsOn: [],
    wasm: 'skmtc_lint.wasm',
    cliDir: 'deno/cli/lint',
    extraFiles: ['THIRD_PARTY_NOTICES.md']
  },
  {
    name: 'skmtc-overlays',
    dependsOn: ['skmtc-lint'],
    wasm: 'skmtc_overlays.wasm',
    cliDir: 'deno/cli/overlays',
    extraFiles: []
  },
  {
    name: 'skmtc-convert',
    dependsOn: ['skmtc-overlays'],
    wasm: 'skmtc_convert.wasm',
    cliDir: 'deno/cli/convert',
    extraFiles: []
  }
]

const isCrateName = (value: string): value is CrateName =>
  crates.some(crate => crate.name === value)

/**
 * The crates to build for a sync of `target`: the crate and each crate that
 * uses it, directly or through another crate, in dependency order. `all`
 * gives every crate.
 */
export const toSyncOrder = (target: CrateName | 'all', table: Crate[] = crates): Crate[] => {
  if (target === 'all') return table

  const chosen = new Set<CrateName>([target])

  // `table` is in dependency order, so one pass reaches each dependent.
  table.forEach(crate => {
    if (crate.dependsOn.some(dependency => chosen.has(dependency))) chosen.add(crate.name)
  })

  return table.filter(crate => chosen.has(crate.name))
}

/** The path dependencies of a Cargo.toml that name a crate of the table. */
export const toPathDependencies = (cargoToml: string): CrateName[] =>
  [...cargoToml.matchAll(/path\s*=\s*"\.\.\/([a-z-]+)"/g)]
    .map(match => match[1])
    .filter(isCrateName)

export type BuildFacts = { size: number; sha256: string }

/** A size as the READMEs write it: `1,954,982`. */
export const formatSize = (size: number): string => size.toLocaleString('en-US')

const sizeLine = /^- Size: ([\d,]+) bytes$/gm
const sumLine = /^- SHA-256: `([0-9a-f]{64})`$/gm

const replaceOnce = (text: string, pattern: RegExp, line: string, label: string) => {
  const matches = [...text.matchAll(pattern)]

  if (matches.length !== 1) {
    throw new Error(`Expected one "${label}" line in the README, found ${matches.length}`)
  }

  return { text: text.replace(pattern, line), before: matches[0][1] }
}

/**
 * Writes the size and the sum of a new build into the README of a CLI
 * folder. Throws when the README does not have exactly one size line and
 * one sum line.
 */
export const rewriteReadme = (
  readme: string,
  facts: BuildFacts
): { text: string; before: { size: string; sha256: string } } => {
  const size = replaceOnce(readme, sizeLine, `- Size: ${formatSize(facts.size)} bytes`, '- Size:')
  const sum = replaceOnce(size.text, sumLine, `- SHA-256: \`${facts.sha256}\``, '- SHA-256:')

  return { text: sum.text, before: { size: size.before, sha256: sum.before } }
}

export type SyncArgs = { target: CrateName | 'all'; dryRun: boolean }

const usage = `Usage: deno task wasm-sync <${crates.map(crate => crate.name).join('|')}|all> [--dry-run]`

export const parseSyncArgs = (args: string[]): SyncArgs => {
  const flags = args.filter(arg => arg.startsWith('--'))
  const names = args.filter(arg => !arg.startsWith('--'))

  const unknown = flags.find(flag => flag !== '--dry-run')
  if (unknown) throw new Error(`Unknown flag: ${unknown}\n${usage}`)

  const [target, ...rest] = names
  if (target === undefined || rest.length > 0) throw new Error(usage)
  if (target !== 'all' && !isCrateName(target)) {
    throw new Error(`Unknown crate: ${target}\n${usage}`)
  }

  return { target, dryRun: flags.includes('--dry-run') }
}

/** The steps for each crate, as the dry run prints them. */
export const describePlan = (order: Crate[]): string[] =>
  order.flatMap((crate, index) => [
    `${index + 1}. ${crate.name}`,
    `   run   ${crate.name}/build-wasm.sh`,
    `   copy  ${crate.name}/target/wasm-out/${crate.wasm} -> ${crate.cliDir}/${crate.wasm}`,
    ...crate.extraFiles.map(file => `   copy  ${crate.name}/${file} -> ${crate.cliDir}/${file}`),
    `   write the size and the SHA-256 in ${crate.cliDir}/README.md`
  ])

const repoRoot = fromFileUrl(new URL('../../', import.meta.url))

/** Runs `<crate>/build-wasm.sh` with its output on the terminal and returns the build. */
export type Build = (crate: Crate, root: string) => Promise<Uint8Array>

const buildInContainer: Build = async (crate, root) => {
  const script = join(root, crate.name, 'build-wasm.sh')
  console.log(`\n== ${crate.name}: ${script}`)

  const status = await new Deno.Command(script, { stdout: 'inherit', stderr: 'inherit' })
    .spawn().status

  if (!status.success) {
    throw new Error(`${crate.name}/build-wasm.sh failed with exit code ${status.code}`)
  }

  return Deno.readFile(join(root, crate.name, 'target', 'wasm-out', crate.wasm))
}

const sha256Of = async (bytes: Uint8Array): Promise<string> =>
  encodeHex(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.byteLength === b.byteLength && a.every((byte, index) => byte === b[index])

type Write = { path: string; data: Uint8Array }

/**
 * Reads the README and the extra files of a crate and returns the files to
 * write and the lines of the report. Writes nothing, so an error here leaves
 * the CLI as it was.
 */
const prepare = async (
  crate: Crate,
  wasm: Uint8Array,
  root: string
): Promise<{ writes: Write[]; report: string[] }> => {
  const cliDir = join(root, crate.cliDir)
  const readmePath = join(cliDir, 'README.md')
  const facts = { size: wasm.byteLength, sha256: await sha256Of(wasm) }
  const readme = rewriteReadme(await Deno.readTextFile(readmePath), facts)

  const extras = await Promise.all(
    crate.extraFiles.map(async file => {
      const from = await Deno.readFile(join(root, crate.name, file))
      const to = await Deno.readFile(join(cliDir, file)).catch(() => new Uint8Array())
      return {
        write: { path: join(cliDir, file), data: from },
        line: `  ${crate.cliDir}/${file}: ${sameBytes(from, to) ? 'unchanged' : 'updated'}`
      }
    })
  )

  const newSize = formatSize(facts.size)
  const unchanged = readme.before.size === newSize && readme.before.sha256 === facts.sha256

  return {
    writes: [
      { path: join(cliDir, crate.wasm), data: wasm },
      { path: readmePath, data: new TextEncoder().encode(readme.text) },
      ...extras.map(extra => extra.write)
    ],
    report: [
      `${crate.name}: ${unchanged ? 'same build as before' : 'new build'}`,
      `  ${crate.cliDir}/${crate.wasm}`,
      `  Size:    ${readme.before.size} -> ${newSize} bytes`,
      `  SHA-256: ${readme.before.sha256}`,
      `        -> ${facts.sha256}`,
      ...extras.map(extra => extra.line)
    ]
  }
}

/**
 * Builds each crate of `order`, then writes the builds, the READMEs and the
 * extra files. It writes nothing until every build has succeeded and every
 * README has its two lines, so a failure leaves the CLI as it was. Returns
 * the lines of the report.
 */
export const sync = async (
  order: Crate[],
  { root = repoRoot, build = buildInContainer }: { root?: string; build?: Build } = {}
): Promise<string[]> => {
  const builds: { crate: Crate; wasm: Uint8Array }[] = []
  for (const crate of order) builds.push({ crate, wasm: await build(crate, root) })

  const prepared = []
  for (const { crate, wasm } of builds) prepared.push(await prepare(crate, wasm, root))

  for (const { path, data } of prepared.flatMap(item => item.writes)) {
    await Deno.writeFile(path, data)
  }

  return prepared.flatMap(item => item.report)
}

const main = async (args: string[]) => {
  const { target, dryRun } = parseSyncArgs(args)
  const order = toSyncOrder(target)

  console.log(`wasm-sync ${target}: ${order.map(crate => crate.name).join(', ')}`)
  console.log(describePlan(order).join('\n'))

  if (dryRun) {
    console.log('\nDry run: nothing was built or written.')
    return
  }

  const report = await sync(order)

  console.log(`\n${report.join('\n')}`)
  console.log('\nNow run the tests that the README of each CLI folder names.')
}

if (import.meta.main) {
  try {
    await main(Deno.args)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    Deno.exit(1)
  }
}
