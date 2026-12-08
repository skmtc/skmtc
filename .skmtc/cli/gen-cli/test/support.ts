/**
 * The checks these tests need from `@skmtc/test-support`, the private test
 * package of the skmtc-generators workspace. That package is not published,
 * so this generator, which lives in a project, keeps its own copy.
 */
import { assert, assertEquals } from '@std/assert'
import type { ResultsItem, ResultType } from '@skmtc/core'
import type { OpenAPIV3 } from 'openapi-types'

/**
 * `text` after `deno fmt`, so that a test compares the code and not its
 * layout. The generator leaves a blank line for each call that a command or
 * group does not have; the consumer formats the output.
 */
export const toFormatted = async (text: string): Promise<string> => {
  const child = new Deno.Command('deno', {
    args: ['fmt', '--ext=ts', '-'],
    stdin: 'piped',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn()
  const writer = child.stdin.getWriter()

  await writer.write(new TextEncoder().encode(text))
  await writer.close()

  const { code, stdout, stderr } = await child.output()

  if (code !== 0) {
    throw new Error(`deno fmt failed: ${new TextDecoder().decode(stderr)}`)
  }

  return new TextDecoder().decode(stdout)
}

const isDocumentObject = (value: unknown): value is OpenAPIV3.Document =>
  typeof value === 'object' && value !== null && 'openapi' in value && 'info' in value

/**
 * Narrow a document literal to `OpenAPIV3.Document`. The `openapi-types`
 * objects have no room for `x-` extension keys.
 */
export const toDocumentObject = (value: unknown, name: string): OpenAPIV3.Document => {
  assert(isDocumentObject(value), `${name} is not an OpenAPI document`)
  return value
}

/** Every `ResultType` leaf in a manifest's results tree: the values only, never the keys. */
export const toResultTypes = (results: ResultsItem): ResultType[] => {
  return Object.values(results).flatMap((value) => {
    if (value === null) {
      return []
    }

    if (typeof value === 'string') {
      return [value]
    }

    if (Array.isArray(value)) {
      return value.flatMap((item) => (item === null ? [] : toResultTypes(item)))
    }

    return toResultTypes(value)
  })
}

/** A run with no subject that failed. */
export const assertNoResultErrors = (manifest: { results: ResultsItem }): void => {
  assertEquals(toResultTypes(manifest.results).filter((result) => result === 'error'), [])
}

/** A run that must fail one of its subjects. */
export const assertHasResultError = (manifest: { results: ResultsItem }): void => {
  assertEquals(toResultTypes(manifest.results).includes('error'), true)
}
