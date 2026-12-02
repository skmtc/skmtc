#!/usr/bin/env -S deno run --allow-read --allow-write --allow-env --allow-run=git
/**
 * Write `docs/directory-plugin` from `docs/skills`: `deno task build-directory-plugin`.
 *
 * Run it in the pull request that edits a skill of the `skmtc` plugin.
 * verify-docs fails until you do, because the Claude directory reads the copy.
 *
 * `--check` reports whether the copy is current, and writes nothing.
 */
import { dirname, fromFileUrl, join } from 'jsr:@std/path@^1'
import { BINARY_FILES, buildDirectoryPlugin, DIRECTORY_PLUGIN_DIR } from './directory-plugin.ts'
import { runGit } from './run-git.ts'

const docsDir = join(dirname(fromFileUrl(import.meta.url)), '..', 'docs')
const skillsDir = join(docsDir, 'skills')
const outDir = join(docsDir, DIRECTORY_PLUGIN_DIR)

const readOrEmpty = (path: string): Promise<string> => Deno.readTextFile(path).catch(() => '')

const listCurrent = async (): Promise<string[]> => {
  const listed = await runGit(outDir, [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '.',
  ]).catch(
    () => '',
  )
  return listed.split('\0').filter((path) => path.length > 0)
}

const expected = await buildDirectoryPlugin(skillsDir)
const binaries = await Promise.all(
  BINARY_FILES.map((path) => Deno.readFile(join(skillsDir, path))),
)

const currentTexts = await Promise.all(
  [...expected.keys()].map((path) => readOrEmpty(join(outDir, path))),
)
const staleTexts = [...expected.keys()].filter((path, index) =>
  currentTexts[index] !== expected.get(path)
)

const currentBinaries = await Promise.all(
  BINARY_FILES.map((path) => Deno.readFile(join(outDir, path)).catch(() => new Uint8Array())),
)
const staleBinaries = BINARY_FILES.filter(
  (_path, index) => currentBinaries[index].join() !== binaries[index].join(),
)

const wanted = new Set([...expected.keys(), ...BINARY_FILES])
const extra = (await listCurrent()).filter((path) => !wanted.has(path))

const stale = [...staleTexts, ...staleBinaries, ...extra]

if (stale.length === 0) {
  console.log(
    `directory plugin: docs/${DIRECTORY_PLUGIN_DIR} matches docs/skills`,
  )
  Deno.exit(0)
}

if (Deno.args.includes('--check')) {
  console.error(
    `directory plugin: docs/${DIRECTORY_PLUGIN_DIR} is stale (${stale.join(', ')})`,
  )
  console.error(
    'Run `deno task build-directory-plugin` and commit the result.',
  )
  Deno.exit(1)
}

await Promise.all(extra.map((path) => Deno.remove(join(outDir, path))))
for (const [path, text] of expected) {
  await Deno.mkdir(dirname(join(outDir, path)), { recursive: true })
  await Deno.writeTextFile(join(outDir, path), text)
}
for (const [index, path] of BINARY_FILES.entries()) {
  await Deno.mkdir(dirname(join(outDir, path)), { recursive: true })
  await Deno.writeFile(join(outDir, path), binaries[index])
}
console.log(
  `directory plugin: wrote ${wanted.size} files to docs/${DIRECTORY_PLUGIN_DIR}`,
)
