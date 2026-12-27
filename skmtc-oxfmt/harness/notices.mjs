// Writes THIRD_PARTY_NOTICES.md from the license files of the crates that end
// up in skmtc_oxfmt.wasm.
//
// usage: node harness/notices.mjs [--check]
// `--check` fails when the file is not up to date. It needs cargo, and the
// crates downloaded (`cargo fetch`).
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'THIRD_PARTY_NOTICES.md')
const cargo = args => execFileSync('cargo', args, { cwd: root, encoding: 'utf8', maxBuffer: 2 ** 28 })

const { packages } = JSON.parse(cargo(['metadata', '--format-version', '1', '--locked']))

const compiled = new Set(
  cargo(['tree', '--locked', '--target', 'wasm32-unknown-unknown', '-e', 'normal,no-proc-macro', '--prefix', 'none', '-f', '{p}'])
    .split('\n')
    .map(line => line.match(/^(\S+) v(\S+)/))
    .filter(match => match && match[1] !== 'skmtc-oxfmt')
    .map(([, name, version]) => `${name} ${version}`)
)

/** The license files in the folder of a crate, or in the root of its repository. */
const licenseFiles = folder => {
  const files = readdirSync(folder).filter(file => /^(licen[cs]e|copying|unlicense)/i.test(file))
  if (files.length > 0) return files.map(file => join(folder, file))
  // A crate of the oxc repository has its license at the root of the checkout.
  const parent = dirname(dirname(folder))
  return existsSync(join(parent, 'Cargo.lock')) ? licenseFiles(parent) : []
}

/** MIT where there is a choice. Unicode-3.0 is never a choice. */
const texts = ({ license, manifest_path }) => {
  const files = licenseFiles(dirname(manifest_path))
  const chosen = files.filter(file => /mit/i.test(basename(file)) || (/unicode/i.test(basename(file)) && /unicode/i.test(license)))
  const plain = files.filter(file => /licen[cs]e(\.\w+)?$/i.test(basename(file)))
  return (chosen.length > 0 ? chosen : plain.length > 0 ? plain : files.slice(0, 1)).map(file => readFileSync(file, 'utf8').trim())
}

const crates = packages
  .filter(({ name, version }) => compiled.has(`${name} ${version}`))
  .map(crate => ({ ...crate, texts: texts(crate) }))
  .sort((a, b) => (a.name < b.name ? -1 : 1))

const rust = readFileSync(join(root, '../skmtc-lint/licenses/rust.txt'), 'utf8').trim()
const byText = new Map([[rust, ['Rust standard library']]])
for (const { name, texts } of crates) for (const text of texts) byText.set(text, [...(byText.get(text) ?? []), name])

const missing = crates.filter(({ texts }) => texts.length === 0)

const text = `# Third-party notices

\`skmtc_oxfmt.wasm\` is oxfmt, of the oxc project, and the libraries that it is
built with. This file has their licenses. \`skmtc-oxfmt/harness/notices.mjs\`
writes it.

| Crate | Version | License |
| --- | --- | --- |
${crates.map(({ name, version, license }) => `| ${name} | ${version} | ${license} |`).join('\n')}
| Rust standard library | | MIT |
${missing.length > 0 ? `\nThese crates have no license text in their package, only the license named above: ${missing.map(({ name, authors }) => `${name}${authors.length > 0 ? ` (${authors.join(', ')})` : ''}`).join(', ')}.\n` : ''}
${[...byText].map(([text, names]) => `## ${names.join(', ')}\n\n\`\`\`text\n${text}\n\`\`\``).join('\n\n')}
`

if (process.argv.includes('--check')) {
  if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
    console.error('THIRD_PARTY_NOTICES.md is not up to date: run node harness/notices.mjs')
    process.exit(1)
  }
} else {
  writeFileSync(out, text)
}
console.log(`${crates.length} crates, ${byText.size} license texts, no text for: ${missing.map(({ name }) => name).join(', ') || 'none'}`)
