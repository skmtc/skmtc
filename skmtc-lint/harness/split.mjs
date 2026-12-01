// Splits a spec into files, in one of the ways people do it, to compare how
// `$ref`s to other files are followed. The document means the same.
//
// - tree: each path and component in a file of its own, which refer to each
//   other directly; the root has a `$ref` to each.
// - back: each path in a file of its own; components stay in the root, and
//   the paths refer back to them.
// - mixed: like tree, but files refer to components by way of the root.
// - shared: the components in one file, which the root's paths refer to. The
//   root keeps what rules look for in it.
//
// usage: node harness/split.mjs <spec> <tree|back|mixed|shared> <json|yaml> <out dir>
// Writes <out dir>/openapi.<json|yaml> and the files it refers to.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const require = createRequire(`${here}node_modules/@stoplight/spectral-core/package.json`)
const { parseWithPointers, safeStringify } = require('@stoplight/yaml')

const [specPath, style, format, out] = process.argv.slice(2)
const spec = JSON.parse(JSON.stringify(parseWithPointers(readFileSync(specPath, 'utf8'), { mergeKeys: true }).data))
const root = `openapi.${format}`

const files = new Map()
const fileName = name => name.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80)

const taken = new Set([root])
const newFile = (folder, name) => {
  for (let i = 0; ; i++) {
    const path = `${folder}${fileName(name)}${i === 0 ? '' : `_${i}`}.${format}`
    if (taken.has(path.toLowerCase())) continue
    taken.add(path.toLowerCase())
    return path
  }
}

const escape = key => key.replace(/~/g, '~0').replace(/\//g, '~1')
const unescape = part => {
  try {
    return decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~')
  } catch {
    return part.replace(/~1/g, '/').replace(/~0/g, '~')
  }
}

// Where the members of a container go: by pointer, a file and a path in it.
const moved = new Map()
const containers = Object.keys(spec.components ?? {})
  .filter(kind => style !== 'shared' || !['securitySchemes', 'examples'].includes(kind))
  .map(kind => ['components', kind])
if (spec.definitions) containers.push(['definitions'])
const isObject = value => value !== null && typeof value === 'object'
const at = path => path.reduce((value, key) => value?.[key], spec)

if (style === 'tree' || style === 'mixed') {
  for (const path of containers) {
    for (const key of Object.keys(at(path) ?? {})) moved.set(`#/${[...path, key].map(escape).join('/')}`, { file: newFile(`${path.join('/')}/`, key), pointer: '' })
  }
}
if (style === 'shared') {
  for (const path of containers) {
    for (const key of Object.keys(at(path) ?? {})) moved.set(`#/${[...path, key].map(escape).join('/')}`, { file: `components.${format}`, pointer: `#/${[path.at(-1), key].map(escape).join('/')}` })
  }
}

// A `$ref` as it is written in `file`.
const rewrite = (ref, file) => {
  if (!ref.startsWith('#/')) return ref
  if (style === 'mixed') return file === root ? ref : `${posix.relative(posix.dirname(file), root)}${ref}`
  const parts = ref.slice(2).split('/').map(unescape).map(escape)
  for (let i = parts.length; i > 0; i--) {
    const target = moved.get(`#/${parts.slice(0, i).join('/')}`)
    if (!target) continue
    const rest = parts.slice(i).join('/')
    const pointer = target.pointer && rest ? `${target.pointer}/${rest}` : target.pointer || (rest ? `#/${rest}` : '')
    if (target.file === file) return pointer || '#'
    const relative = posix.relative(posix.dirname(file), target.file)
    return `${relative.startsWith('.') ? relative : `./${relative}`}${pointer}`
  }
  if (file === root) return ref
  return `${posix.relative(posix.dirname(file), root)}${ref}`
}

const copy = (value, file) => {
  if (Array.isArray(value)) return value.map(item => copy(item, file))
  if (!isObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, key === '$ref' && typeof member === 'string' ? rewrite(member, file) : copy(member, file)]))
}

const result = copy(spec, root)
if (style !== 'shared') {
  for (const [key, item] of Object.entries(spec.paths ?? {})) {
    if (!isObject(item) || key.startsWith('x-') || typeof item.$ref === 'string') continue
    const file = newFile('paths/', key)
    files.set(file, copy(item, file))
    result.paths[key] = { $ref: `./${file}` }
  }
}
if (style === 'tree' || style === 'mixed') {
  for (const path of containers) {
    const container = path.reduce((value, key) => value[key], result)
    for (const [key, member] of Object.entries(at(path) ?? {})) {
      const { file } = moved.get(`#/${[...path, key].map(escape).join('/')}`)
      files.set(file, copy(member, file))
      container[key] = { $ref: `./${file}` }
    }
  }
}
if (style === 'shared') {
  const file = `components.${format}`
  const shared = {}
  for (const path of containers) shared[path.at(-1)] = copy(at(path), file)
  files.set(file, shared)
  for (const [first, kind] of containers) {
    if (kind) delete result.components[kind]
    else delete result[first]
  }
}
files.set(root, result)

for (const [path, value] of files) {
  const target = join(out, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, format === 'json' ? `${JSON.stringify(value, null, 2)}\n` : safeStringify(value, { lineWidth: -1, noRefs: true }))
}
