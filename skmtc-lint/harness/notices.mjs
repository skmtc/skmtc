// Writes THIRD_PARTY_NOTICES.md from the license files of the packages that
// skmtc-lint is translated from, has data from, or is built with.
//
// usage: node harness/notices.mjs [--check]
// `--check` fails when the file is not up to date. It needs the packages of
// harness/ and vscode/ installed, and cargo. Texts that no package has are in
// licenses/.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}THIRD_PARTY_NOTICES.md`
const only = list => {
  if (list.length !== 1) throw new Error(`expected one of ${JSON.stringify(list)}`)
  return list[0]
}

/** A package of npm: its version, license and license text. */
const npm = (folder, name) => {
  const path = realpathSync(join(root, folder, 'node_modules', name))
  const { version, license } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
  const file = readdirSync(path).find(f => /^licen[cs]e/i.test(f))
  // This one has none, but is in the same repository as the others.
  const text = file ? readFileSync(join(path, file), 'utf8') : name === '@stoplight/spectral-runtime' ? npm(folder, '@stoplight/spectral-core').text : undefined
  if (!text) throw new Error(`${name} has no license file`)
  return { name, version, license, text }
}

const kept = (name, file, license, version = '') => ({ name, version, license, text: readFileSync(`${root}licenses/${file}`, 'utf8') })

/** The crates that end up in the wasm module, under MIT where there is a choice. */
const crates = () => {
  const tree = execFileSync('cargo', ['tree', '--target', 'wasm32-unknown-unknown', '-e', 'normal,no-proc-macro', '--prefix', 'none', '-f', '{p}|{l}'], { cwd: root, encoding: 'utf8' })
  const lines = [...new Set(tree.split('\n').map(line => line.replace(' (*)', '').trim()))].filter(line => line && !line.startsWith('skmtc-lint '))
  const registry = `${homedir()}/.cargo/registry/src`
  return lines.sort().map(line => {
    const [, name, version, licenses] = line.match(/^(\S+) v(\S+)(?: \([^)]*\))?\|(.*)$/)
    const path = only(readdirSync(registry).map(index => `${registry}/${index}/${name}-${version}`).filter(existsSync))
    const isMit = /\bMIT\b/.test(licenses)
    const file = isMit ? 'LICENSE-MIT' : 'LICENSE'
    return { name, version, license: isMit ? 'MIT' : licenses, text: readFileSync(`${path}/${file}`, 'utf8') }
  })
}

const copyrights = text =>
  [...new Set(text.split('\n').map(line => line.trim()).filter(line => /^copyright\b/i.test(line) && /©|\(c\)|\d{4}|mozilla/i.test(line) && !/\[yyyy\]|\{yyyy\}/.test(line)))]

const translated = [
  [['@stoplight/spectral-core', '@stoplight/spectral-runtime', '@stoplight/spectral-parsers'], 'src/lint.rs, src/doc.rs, src/ruleset.rs, src/diagnostics.rs'],
  [['@stoplight/spectral-rulesets', '@stoplight/spectral-functions', '@stoplight/spectral-formats'], 'src/rules, src/schema'],
  [['@stoplight/spectral-ruleset-migrator'], 'src/ruleset.rs'],
  [['@stoplight/json-ref-resolver', '@stoplight/json', '@stoplight/path'], 'src/doc.rs, src/files.rs'],
  [['dependency-graph'], 'src/doc.rs'],
  [['@stoplight/yaml'], 'src/yaml'],
  [['@stoplight/yaml-ast-parser'], 'src/yaml/loader.rs'],
  [['ajv', 'ajv-draft-04', 'ajv-errors'], 'src/schema'],
  [['ajv-formats'], 'src/schema/formats.rs'],
  [['json-schema-traverse'], 'src/schema/mod.rs'],
  [['@stoplight/better-ajv-errors'], 'src/schema/pretty.rs']
].flatMap(([names, where]) => names.map(name => ({ ...npm('harness', name), where })))
translated.splice(translated.findIndex(p => p.name === '@stoplight/yaml-ast-parser') + 1, 0, { ...kept('js-yaml', 'js-yaml.txt', 'MIT'), where: 'src/yaml/loader.rs, by way of yaml-ast-parser' })

const compiled = [...crates(), kept('Rust standard library', 'rust.txt', 'MIT')]
const bundled = ['ts-pattern', 'tiny-invariant', 'zod'].map(name => npm('vscode', name))
const jsonSchema = kept('JSON Schema', 'json-schema.txt', 'BSD-3-Clause or AFL-3.0')

const row = cells => `| ${cells.join(' | ')} |`
const table = (heads, rows) => [row(heads), row(heads.map(() => '---')), ...rows.map(row)].join('\n')
const about = p => [p.name, p.version, p.license, copyrights(p.text).join('<br>')]

const apache = translated.find(p => p.name === '@stoplight/spectral-core').text
const others = [...translated, jsonSchema, ...compiled, ...bundled].filter(p => p.license !== 'Apache-2.0')
// Word for word, but for empty lines around it.
const whole = text => text.replace(/^(?:[ \t]*\n)+/, '').trimEnd()
const byText = new Map()
for (const p of others) byText.set(whole(p.text), [...new Set([...(byText.get(whole(p.text)) ?? []), p.name])])

const text = `# Third-party notices

skmtc-lint is in part a translation of other projects to Rust. It also has
data files from other projects, and is built with libraries. This file has
their copyright notices and licenses. \`harness/notices.mjs\` writes it.

## Translated to Rust

These are the work of their authors. The files named here were translated from
their JavaScript and TypeScript to Rust, and changed.

${table(['Project', 'Version', 'License', 'Copyright', 'Where'], translated.map(p => [...about(p), p.where]))}

\`@stoplight/yaml-ast-parser\` is Stoplight's fork of MuleSoft's
\`yaml-ast-parser\`, which is a fork of \`js-yaml\`.
\`@stoplight/better-ajv-errors\` is Stoplight's fork of Atlassian's
\`better-ajv-errors\`.

## Data files

These are copies without changes.

${table(
  ['Files', 'From', 'License', 'Copyright'],
  [
    ['src/schema/oas-2.0.json, oas-3.0.json, oas-3.1, oas-3.2', 'The OpenAPI Specification, as `@stoplight/spectral-rulesets` has it', 'Apache-2.0', 'Copyright The Linux Foundation<br>Copyright 2018 Stoplight, Inc.'],
    ['src/schema/draft-04.json', 'JSON Schema, as `ajv-draft-04` has it', jsonSchema.license, copyrights(jsonSchema.text).join('<br>')],
    ['src/schema/json-schema-2020-12', 'JSON Schema, as `ajv` has it', jsonSchema.license, copyrights(jsonSchema.text).join('<br>')]
  ]
)}

## Compiled into the library and the wasm module

Where a library can be had under several licenses, this is the one it is used
under. Rust's COPYRIGHT-library.html has the notices for the parts of its
standard library.

${table(['Library', 'Version', 'License', 'Copyright'], compiled.map(about))}

## Bundled into the VS Code extension

${table(['Library', 'Version', 'License', 'Copyright'], bundled.map(about))}

## Licenses

### Apache License 2.0

For all of the above that are under it. The copyright line at its end is that
of Spectral and Stoplight's other projects; the tables have the others'.

\`\`\`
${whole(apache)}
\`\`\`

${[...byText].map(([text, names]) => `### ${names.join(', ')}\n\n\`\`\`\n${text}\n\`\`\``).join('\n\n')}
`

if (process.argv.includes('--check')) {
  if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
    console.error('THIRD_PARTY_NOTICES.md is not up to date. Run `node harness/notices.mjs`.')
    process.exit(1)
  }
} else {
  writeFileSync(out, text)
}
