import { assert } from '@std/assert'
import { fromFileUrl } from '@std/path'
import * as v from 'valibot'
import type { SystemSettings } from '@/types/Settings.ts'

type ParseBoundedArgs = {
  openapi: string
  schemas: Record<string, unknown>
  paths?: Record<string, unknown>
  system?: SystemSettings
  /** The pointers of ref targets to give beside the schema components. */
  targets?: string[]
}

const parsedSchema = v.object({
  milliseconds: v.number(),
  schemas: v.record(v.string(), v.unknown()),
  issues: v.array(v.object({ level: v.string(), type: v.string(), message: v.string() }))
})

type ToInlinedArgs = {
  value: unknown
  /** Every schema of the parsed document, by key. */
  schemas: Record<string, unknown>
  /** The keys of the schemas the parser extracted. */
  extracted: Set<string>
  /** The extracted schemas that `value` is in. One of them stays a `$ref`, so a schema that refers to itself ends. */
  within?: string[]
}

/** `value` with each `$ref` to an extracted schema replaced by that schema: the schema as its author wrote it. */
const toInlined = ({ value, schemas, extracted, within = [] }: ToInlinedArgs): unknown => {
  if (Array.isArray(value)) {
    return value.map(item => toInlined({ value: item, schemas, extracted, within }))
  }

  if (typeof value !== 'object' || value === null) {
    return value
  }

  const $ref: unknown = Reflect.get(value, '$ref')
  const key = typeof $ref === 'string' ? $ref.replace('#/components/schemas/', '') : undefined

  if (key !== undefined && extracted.has(key) && !within.includes(key)) {
    return toInlined({ value: schemas[key], schemas, extracted, within: [...within, key] })
  }

  return Object.fromEntries(
    Object.entries(value).map(([name, child]) => [name, toInlined({ value: child, schemas, extracted, within })])
  )
}

/**
 * Parses a document in its own process under a time and heap bound, and checks
 * that the parse takes less than a second: running out of memory cannot be
 * caught, and it would take the test run with it. Each schema is given as
 * `toJsonSchema` (`core/test/toJsonSchema.ts`) writes it, where only an intersection has an `allOf`, with the
 * keywords of refs and intersections that it leaves out. A schema that the
 * parser extracted from a position is given at that position, and not as a
 * schema of its own: these tests read a schema as its author wrote it.
 */
export const parseBounded = async ({ openapi, schemas, paths = {}, system, targets = [] }: ParseBoundedArgs) => {
  const document = { openapi, info: { title: 't', version: '1' }, paths, components: { schemas } }
  const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: [
      'run',
      '--no-check',
      '--allow-read',
      '--allow-env',
      '--v8-flags=--max-old-space-size=256',
      fromFileUrl(import.meta.resolve('./parseBoundedMain.ts')),
      JSON.stringify({ document, system, targets })
    ],
    signal: AbortSignal.timeout(20_000)
  }).output()

  assert(success, `The parse did not return: ${new TextDecoder().decode(stderr).slice(0, 500)}`)

  const result = v.parse(parsedSchema, JSON.parse(new TextDecoder().decode(stdout)))

  assert(result.milliseconds < 1000, `The parse took ${result.milliseconds} ms`)

  const extracted = new Set(Object.keys(result.schemas).filter(key => !Object.hasOwn(schemas, key) && !targets.includes(key)))

  return {
    ...result,
    schemas: Object.fromEntries(
      Object.entries(result.schemas)
        .filter(([key]) => !extracted.has(key))
        .map(([key, value]) => [key, toInlined({ value, schemas: result.schemas, extracted })])
    )
  }
}
