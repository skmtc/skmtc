/**
 * Cake Shop Names is the valid document with the patterns that are hard to
 * render (`@skmtc/cake-shop`): names that are no names in code, names that
 * clash, and values with their own text in a request. It has one pattern for
 * each of 3.0, 3.1 and 3.2, built from one list.
 *
 * A failure here means that core reports an issue for a pattern. Then the pattern
 * is an edge case, which belongs in the edge case list and in Cake Shop
 * Full, or core has a fault.
 */

import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import names30 from '@skmtc/cake-shop/names/3.0' with { type: 'json' }
import names31 from '@skmtc/cake-shop/names/3.1' with { type: 'json' }
import names32 from '@skmtc/cake-shop/names/3.2' with { type: 'json' }
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

const parse = (document: unknown, name: string) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, name) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  if (parsed.type !== 'oas') {
    throw new Error('Expected an OpenAPI document')
  }

  return {
    issues: context.issues.map(
      ({ level, type, message, location }) => `${level} ${type} at ${location}: ${message}`
    ),
    schemas: Object.keys(parsed.value.components.schemas),
    operations: parsed.value.operations.map(({ method, path }) => `${method} ${path}`)
  }
}

const documents = {
  '3.0': { source: names30, parsed: parse(names30, 'names.3.0.json') },
  '3.1': { source: names31, parsed: parse(names31, 'names.3.1.json') },
  '3.2': { source: names32, parsed: parse(names32, 'names.3.2.json') }
}

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head']

for (const [version, { source, parsed }] of Object.entries(documents)) {
  Deno.test(`Cake Shop Names ${version} parses with no issue`, () => {
    assertEquals(parsed.issues, [])
  })

  Deno.test(`Cake Shop Names ${version}: core keeps each component schema`, () => {
    const declared = Object.keys(source.components.schemas)

    assertEquals(
      declared.filter(name => !parsed.schemas.includes(name)),
      []
    )
  })

  Deno.test(`Cake Shop Names ${version}: core keeps each operation`, () => {
    const declared = Object.entries(source.paths).flatMap(([path, item]) =>
      Object.keys(item)
        .filter(method => METHODS.includes(method))
        .map(method => `${method} ${path}`)
    )

    assertEquals(
      declared.filter(operation => !parsed.operations.includes(operation)),
      []
    )
  })
}
