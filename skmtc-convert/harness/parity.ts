// Compares the crate with the two TypeScript packages that the CLI used
// before it:
//   2.0 to 3.0 with `@skmtc/swagger2openapi` (deno/swagger2openapi)
//   3.1 to 3.0 with `@skmtc/openapi-down-convert` (deno/openapi-down-convert)
//
// For each file it converts with the native command and with the package,
// and says whether the two documents are equal as values. The order of keys
// does not count. When they are not equal, it prints the first 10 JSON
// pointers where they differ, with both values.
//
// A Swagger 2.0 file gets the first comparison and a 3.1 file gets the
// second. A file of another version is skipped.
//
// Build the command first:
//   cargo build --release
// With a target folder of your own, give the same CARGO_TARGET_DIR here.
//
// usage: deno run -A --config ../../deno/deno.json parity.ts <file> [...]
import { convertObj } from '../../deno/swagger2openapi/mod.ts'
import { Converter } from '../../deno/openapi-down-convert/mod.ts'

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

/**
 * How many places of difference to print for one file and direction.
 * `PARITY_MAX_DIFFERENCES=100` prints more.
 */
const MAX_DIFFERENCES = Number(Deno.env.get('PARITY_MAX_DIFFERENCES')) || 10

/** How much of a value to print. A full schema would hide the other lines. */
const MAX_VALUE_LENGTH = 200

type Difference = { pointer: string; native: string; reference: string }

type Direction = { from: string; to: string; reference: (document: JsonObject) => unknown }

const DIRECTIONS: Direction[] = [
  { from: '2.0', to: '3.0', reference: document => convertObj(document, {}).openapi },
  { from: '3.1', to: '3.0', reference: document => new Converter(document, {}).convert() }
]

const isObject = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isJson = (value: unknown): value is Json => {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true
  }

  if (Array.isArray(value)) {
    return value.every(isJson)
  }

  return isObject(value) && Object.values(value).every(isJson)
}

const isJsonObject = (value: unknown): value is JsonObject => isObject(value) && isJson(value)

const targetFolder = Deno.env.get('CARGO_TARGET_DIR') ?? new URL('../target', import.meta.url).pathname
const NATIVE = `${targetFolder}/release/skmtc-convert`

type NativeResult = { document: Json; notes: string[] } | { error: string }

/** Runs the native command. Its notes are the lines of stderr. */
const native = async (file: string, to: string): Promise<NativeResult> => {
  const { success, stdout, stderr } = await new Deno.Command(NATIVE, {
    args: [file, '--to', to],
    stdout: 'piped',
    stderr: 'piped'
  }).output()

  const messages = new TextDecoder().decode(stderr).split('\n').filter(line => line !== '')

  if (!success) {
    return { error: messages.join(' ') }
  }

  const document: unknown = JSON.parse(new TextDecoder().decode(stdout))

  return isJson(document) ? { document, notes: messages } : { error: 'The output is not JSON.' }
}

/**
 * `2.0`, `3.0`, `3.1` or `3.2`, from the text of a JSON or YAML document:
 * the value of the first `swagger` or `openapi` key.
 */
const versionIn = (text: string): string | undefined =>
  text.match(/^\s*\{?\s*["']?(?:swagger|openapi)["']?\s*:\s*["']?(\d+\.\d+)/m)?.[1]

const pointerPart = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1')

const show = (value: unknown): string => {
  if (value === undefined) {
    return '(nothing)'
  }

  const text = JSON.stringify(value)

  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}... (${text.length} chars)` : text
}

/**
 * Adds to `out` the places where the two values differ, in the order of the
 * document. It stops at `MAX_DIFFERENCES`, and returns the count of all
 * places.
 */
const compare = (left: unknown, right: unknown, pointer: string, out: Difference[]): number => {
  if (Array.isArray(left) && Array.isArray(right)) {
    const length = Math.max(left.length, right.length)

    return Array.from({ length }, (_, index) => index).reduce(
      (count, index) => count + compare(left[index], right[index], `${pointer}/${index}`, out),
      0
    )
  }

  if (isObject(left) && isObject(right)) {
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])]

    return keys.reduce(
      (count, key) => count + compare(left[key], right[key], `${pointer}/${pointerPart(key)}`, out),
      0
    )
  }

  if (left === right) {
    return 0
  }

  if (out.length < MAX_DIFFERENCES) {
    out.push({ pointer: pointer === '' ? '#' : `#${pointer}`, native: show(left), reference: show(right) })
  }

  return 1
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Returns whether the two documents were equal. */
const check = async (file: string, source: JsonObject, direction: Direction): Promise<boolean> => {
  const label = `${file}: ${direction.from} -> ${direction.to}`
  const converted = await native(file, direction.to)

  if ('error' in converted) {
    console.log(`${label}: the native command failed: ${converted.error}`)
    return false
  }

  // The reference gets a copy of its own: `convertObj` changes its argument.
  const reference = (() => {
    try {
      return { document: direction.reference(structuredClone(source)) }
    } catch (error) {
      return { error: errorText(error) }
    }
  })()

  if ('error' in reference) {
    console.log(`${label}: the TypeScript reference failed: ${reference.error}`)
    return false
  }

  const differences: Difference[] = []
  const count = compare(converted.document, reference.document, '', differences)

  if (count === 0) {
    console.log(`${label}: equal (${converted.notes.length} notes)`)
    return true
  }

  console.log(`${label}: ${count} differences (${converted.notes.length} notes). The first ${differences.length}:`)

  differences.forEach(({ pointer, native, reference }) => {
    console.log(`  ${pointer}`)
    console.log(`    native:     ${native}`)
    console.log(`    TypeScript: ${reference}`)
  })

  return false
}

if (Deno.args.length === 0) {
  console.error('usage: deno run -A --config ../../deno/deno.json parity.ts <file> [...]')
  Deno.exit(2)
}

const results: boolean[] = []

for (const file of Deno.args) {
  const version = versionIn(await Deno.readTextFile(file))

  // The native command reads JSON and YAML. A conversion to the version that
  // the document has changes nothing, so this gives the source as JSON, as
  // the crate reads it. Both sides then start from the same values.
  const read = version ? await native(file, version) : undefined
  const document = read && 'document' in read && isJsonObject(read.document) ? read.document : undefined

  if (!document) {
    const reason = read && 'error' in read ? read.error : 'it does not say which version it has'
    console.log(`${file}: cannot be read as an OpenAPI document: ${reason}`)
    results.push(false)
    continue
  }

  const direction = DIRECTIONS.find(({ from }) => from === version)

  if (!direction) {
    console.log(`${file}: skipped, version ${version} has no TypeScript reference`)
    continue
  }

  results.push(await check(file, document, direction))
}

Deno.exit(results.every(Boolean) ? 0 : 1)
