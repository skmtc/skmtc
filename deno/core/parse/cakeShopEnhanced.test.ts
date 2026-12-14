/**
 * Cake Shop Enhanced is Cake Shop Main with one site for each edge case of
 * the list (`@skmtc/cake-shop`). A site has the tag `x-skmtc-edge-case` with
 * the id of its case.
 *
 * Core's record test (`openapiEdgeCases.test.ts`) parses each site alone.
 * This test parses them together, in a full document. It says three things:
 * core reports the issues of the list at each site, it reports no issue at
 * another place, and the part that is Main parses as Main does.
 */

import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import { edgeCases } from '@skmtc/cake-shop/edge-cases'
import enhanced30 from '@skmtc/cake-shop/enhanced/3.0' with { type: 'json' }
import enhanced31 from '@skmtc/cake-shop/enhanced/3.1' with { type: 'json' }
import enhanced32 from '@skmtc/cake-shop/enhanced/3.2' with { type: 'json' }
import { TAG } from '@skmtc/cake-shop/enhanced/sites'
import { isInSite, toTaggedSites } from '@skmtc/cake-shop/enhanced/tagged-sites'
import main30 from '@skmtc/cake-shop/main/3.0' with { type: 'json' }
import main31 from '@skmtc/cake-shop/main/3.1' with { type: 'json' }
import main32 from '@skmtc/cake-shop/main/3.2' with { type: 'json' }
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

const TRAIL = 'TEST'

const parse = (document: unknown, name: string) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, name) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail([TRAIL]))

  if (parsed.type !== 'oas') {
    throw new Error('Expected an OpenAPI document')
  }

  return {
    // The location of an issue is the trail and then the keys of the document.
    issues: context.issues.map(({ type, location }) => ({
      type,
      path: String(location).split(':').slice(1)
    })),
    schemas: Object.fromEntries(
      Object.entries(parsed.value.components.schemas).map(([key, schema]) => [
        key,
        toJsonSchema(schema, { resolve: false })
      ])
    ),
    operations: Object.fromEntries(
      parsed.value.operations.map(operation => [
        `${operation.method} ${operation.path}`,
        toJsonSchema(operation)
      ])
    )
  }
}

const versions = [
  { version: '3.0', enhanced: enhanced30, main: main30 },
  { version: '3.1', enhanced: enhanced31, main: main31 },
  { version: '3.2', enhanced: enhanced32, main: main32 }
]

for (const { version, enhanced, main } of versions) {
  const sites = toTaggedSites(enhanced)
  const parsed = parse(enhanced, `enhanced.${version}.json`)

  // In 3.0 each keyword beside a `$ref` is reported, and the tag of a site
  // whose schema is a `$ref` is such a keyword. That issue is from the tag,
  // not from the case.
  const issues = parsed.issues.filter(({ path }) => path.at(-1) !== TAG)

  Deno.test(`Enhanced ${version}: core reports no issue outside the sites`, () => {
    const outside = issues
      .filter(({ path }) => !sites.some(site => isInSite(site, path)))
      .map(({ type, path }) => `${type} ${path.join('/')}`)

    assertEquals(outside, [])
  })

  Deno.test(`Enhanced ${version}: core reports the issues of the list at each site`, () => {
    const found = sites.map(site => ({
      id: site.id,
      issues: issues.filter(({ path }) => isInSite(site, path)).map(({ type }) => type)
    }))
    const listed = sites.map(({ id }) => ({
      id,
      issues: edgeCases.find(edgeCase => edgeCase.id === id)?.issues
    }))

    assertEquals(found, listed)
  })

  Deno.test(`Enhanced ${version}: the part that is Main parses as Main ${version} does`, () => {
    const alone = parse(main, `main.${version}.json`)

    for (const [key, schema] of Object.entries(alone.schemas)) {
      assertEquals(parsed.schemas[key], schema, key)
    }

    for (const [key, operation] of Object.entries(alone.operations)) {
      assertEquals(parsed.operations[key], operation, key)
    }
  })
}
