/**
 * The cases where what the OpenAPI rules say and what API documents mean by it
 * differ, and which of the two core follows. This file is the record: a test
 * that fails here means that a decision changed. Change the case in the same
 * pull request, and say why.
 *
 * The text of each case is in the list of `@skmtc/cake-shop`
 * (`cake-shop/edge-cases.json`): its title, what the rules and practice say,
 * the reading, the issues, the ticket and the count of documents. A case here
 * has the `id` of its entry and the result. The schema of each case is its
 * site in `cake-shop/full/sites.ts`, which Cake Shop Full is built
 * from too. The lint rules of
 * `skmtc:edge-cases` and the page `docs/reference/openapi-edge-cases.md` read
 * the same list.
 *
 * To choose a reading for a new case:
 * 1. When both readings accept the same values, parse to the simplest schema.
 * 2. When they differ, follow the rules.
 * 3. Follow practice instead only when the meaning is clear and the case is
 *    common.
 *
 * `reading`, in the list:
 * - `rules`: core does what the specification of the version says.
 * - `practice`: core does what authors mean.
 * - `neither`: decided to stay as it is. The case is rare, core reports it, and
 *   either reading takes more code than it is worth.
 * - `undecided`: no reading is chosen, and core may do neither. The test states
 *   what it does today, so the case is not forgotten. It is no reason to keep
 *   the result. `ticket` is where it is to be decided, when there is one.
 *
 * `documents`: how many of the 1,981 harvest documents have the case
 * (2026-11-25), from the raw documents. A case without a type counts only
 * schemas that are no member of a union or an allOf, where a type can come from
 * beside it. The type beside a kept ref is 0 from the parsed result.
 */

import { assert, assertEquals } from '@std/assert'
import { edgeCases } from '@skmtc/cake-shop/edge-cases'
import { type SiteVersion, sites, toSharedSchemas } from '@skmtc/cake-shop/full/sites'
import { isRecord } from '@skmtc/cake-shop/merge'
import { parseBounded } from '@/test/parseBounded.ts'
import { parseSettings } from '@/types/Settings.ts'
import * as v from 'valibot'

type Version = '3.0.3' | '3.1.0' | '3.2.0'

type EdgeCase = {
  /** The `id` of the case in the list of `@skmtc/cake-shop`. */
  id: string
  /** `X` as `toJsonSchema` writes it; `undefined` when it is removed. */
  expected: unknown
}

/** The version that a test parses for a version of the list. */
const PARSED: Record<SiteVersion, Version> = { '3.0': '3.0.3', '3.1': '3.1.0', '3.2': '3.2.0' }

/** The file of this test, as the list names it. */
const RECORD = 'core/parse/openapiEdgeCases.test.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }

/** An object as `toJsonSchema` writes it: it closes an object that says nothing. */
const closed = (properties: Record<string, unknown>) => ({ type: 'object', properties, additionalProperties: false })

const cases: EdgeCase[] = [
  {
    id: 'nullable-beside-single-allof',
    expected: { ...ref('Obj'), nullable: true }
  },
  {
    id: 'allof-one-member-allows-null',
    expected: { ...closed({ a: text, b: text }), nullable: true }
  },
  {
    id: 'type-beside-kept-ref-to-nullable',
    expected: {
      ...closed({}),
      properties: { self: { allOf: [ref('X'), ref('Loop'), { type: 'object', additionalProperties: false }] } }
    }
  },
  {
    id: 'nullable-enum-without-null',
    expected: { type: 'string', nullable: true, enum: ['a'] }
  },
  {
    id: 'enum-null-without-nullable',
    // Only the null member is removed, with a warning. The schema is not
    // nullable. skmtc#399 asks for the practice reading instead.
    expected: { type: 'string', enum: ['a'] },
  },
  {
    id: 'integer-enum-of-strings',
    // The whole enum is removed, so any integer is valid.
    expected: { type: 'integer' },
  },
  {
    id: 'nullable-beside-ref-3-0',
    expected: ref('Obj'),
  },
  {
    id: 'nullable-beside-ref-3-1',
    expected: { ...ref('Obj'), nullable: true }
  },
  {
    id: 'nullable-beside-type-3-1',
    expected: { type: 'string', nullable: true }
  },
  {
    id: 'null-type-member-3-0',
    // The member is left out with no issue, so null is lost.
    expected: ref('Obj')
  },
  {
    id: 'type-list-3-0',
    // Any value is valid, with no issue.
    expected: {}
  },
  {
    id: 'properties-without-type-3-0',
    expected: closed({ a: text }),
  },
  {
    id: 'properties-without-type-3-1',
    expected: closed({ a: text })
  },
  {
    id: 'items-without-type',
    expected: { type: 'array', items: text },
  },
  {
    id: 'string-keyword-without-type',
    // The keyword is lost, with an issue.
    expected: {},
  },
  {
    id: 'required-without-type',
    // The keyword is lost, with an issue.
    expected: {},
  },
  {
    id: 'required-boolean',
    expected: closed({ a: text }),
  },
  {
    id: 'default-string-on-number',
    expected: { type: 'integer' },
  },
  {
    id: 'const-3-0',
    expected: text,
  },
  {
    id: 'numeric-exclusive-minimum-3-0',
    expected: undefined,
  },
  {
    id: 'additional-properties-false-beside-merging-allof',
    expected: closed({ a: text, b: text })
  },
  {
    id: 'additional-properties-false-beside-kept-ref-allof',
    // Neither: it closes the member that the others merge into, with their properties.
    expected: { allOf: [ref('Base'), closed({ b: text })] }
  },
  {
    id: 'type-beside-single-allof-same-type',
    expected: closed({ self: { ...ref('X'), nullable: true } })
  },
  {
    id: 'type-beside-single-anyof-same-type',
    // The same schema as the case above in another spelling, with another result.
    expected: closed({
      self: { nullable: true, allOf: [{ type: 'object', additionalProperties: false }, ref('X')] }
    })
  },
  {
    id: 'type-beside-single-allof-to-nullable',
    // A ref, so null is valid. The two-member spelling excludes it: see the type beside a kept ref.
    expected: ref('OrNull')
  },
  {
    id: 'narrowing-type-beside-single-allof',
    // The type is left out when the ref resolves, and reported as skipped.
    expected: ref('Num')
  },
  {
    id: 'empty-union',
    // No value is valid, so the schema is removed.
    expected: undefined
  },
  {
    id: 'union-member-left-out',
    // The member with `not` is left out, with no issue. One member stays, so the union is that member.
    expected: { type: 'boolean' }
  },
  {
    id: 'keyword-of-another-type',
    // The keyword is lost, with an issue.
    expected: { type: 'string' }
  },
  {
    id: 'type-beside-union-excludes-member',
    // Undecided: a generator does not get the string member, and there is no issue.
    expected: closed({ a: text })
  },
  {
    id: 'type-beside-union-excludes-each-member',
    // Undecided: no member stays, so the schema is removed, with an issue.
    expected: undefined
  },
  {
    id: 'not',
    // The policy `parse.not: strict`. `notSystem.test.ts` has the other setting.
    expected: undefined
  },
  {
    id: 'keyword-with-no-form',
    expected: { type: 'object', additionalProperties: false }
  },
  {
    id: 'discriminator-without-union',
    expected: closed({ kind: text })
  },
  {
    id: 'unevaluated-properties-beside-allof',
    expected: ref('Obj')
  },
  {
    id: 'default-null-not-nullable',
    expected: { type: 'integer' }
  },
  {
    id: 'allof-members-of-two-types',
    // The policy `parse.allOf: strict`. `allOfSystem.test.ts` has the other setting.
    expected: undefined
  },
  {
    id: 'allof-enums-share-no-value',
    expected: undefined
  },
  {
    id: 'schema-member-of-itself',
    // Undecided: the ref stays, so X is made of X.
    expected: { allOf: [ref('X'), closed({ a: text })] }
  },
  {
    id: 'variant-extends-its-union',
    // Undecided: each ref of the cycle stays, so X is made of a schema that is made of X.
    expected: { allOf: [closed({ kind: text }), ref('Variant')] }
  },
  {
    id: 'required-cycle',
    expected: { ...closed({ next: ref('X') }), required: ['next'] }
  },
  {
    id: 'allof-member-leads-back',
    // The policy `parse.intersections: cycles`. `intersections.test.ts` has the other settings.
    expected: { allOf: [ref('Holder'), closed({ b: text })] }
  }
]

const recorded = edgeCases.filter(({ test }) => test === RECORD)

// A setting that core does not have would send a reader to a key that does nothing.
Deno.test('each parse setting that the list names is a setting of core, with that value', () => {
  const named = edgeCases.flatMap(({ handling }) => (handling?.route === 'setting' ? [handling.setting] : []))
  const unknown = named.filter(({ key, value }) => {
    const result = v.safeParse(parseSettings, { [key]: value })

    return !result.success || !Object.hasOwn(result.output, key)
  })

  assertEquals(unknown, [])
})

Deno.test('each case here has a site with component schemas', () => {
  const withSite = sites.filter(({ schemas }) => schemas !== undefined).map(({ id }) => id)

  assertEquals(
    cases.map(({ id }) => id).filter(id => !withSite.includes(id)),
    []
  )
})

Deno.test('each case of the list that names this file has a case here, and each case here is in the list', () => {
  const here = [...cases.map(({ id }) => id), 'callbacks'].sort()

  assertEquals(here, recorded.map(({ id }) => id).sort())
})

for (const { id, expected } of cases) {
  const entry = recorded.find(edgeCase => edgeCase.id === id)
  const site = sites.find(candidate => candidate.id === id)?.schemas

  if (entry === undefined || site === undefined) {
    continue
  }

  const { title, rules, practice, reading, ticket, versions, issues } = entry

  for (const listed of versions) {
    const version = PARSED[listed]

    Deno.test(`${version} ${title}: ${reading}${ticket === null ? '' : ` (${ticket})`}`, async () => {
      const result = await parseBounded({
        openapi: version,
        schemas: { ...toSharedSchemas(listed), ...site(listed) }
      })

      const message = `The rules: ${rules}. Practice: ${practice}.`

      assertEquals(result.schemas.X, expected, message)
      assertEquals(result.issues.map(({ type }) => type).filter(type => type !== 'INVALID_DEPENDENCY_REF'), issues, message)
    })
  }
}

// `callbacks` is a case of an operation, so it has no schema `X`. Its versions
// and its issues are those of the list, as for each other case.
const callbacks = recorded.find(({ id }) => id === 'callbacks')
const callbacksSite = sites.find(({ id }) => id === 'callbacks')?.document

for (const listed of callbacks?.versions ?? []) {
  const version = PARSED[listed]

  Deno.test(`${version} ${callbacks?.title}: core does not read them (${callbacks?.reading})`, async () => {
    const paths = callbacksSite?.(listed).paths

    assert(isRecord(paths), 'The callbacks site has no paths')

    const result = await parseBounded({ openapi: version, schemas: {}, paths })

    assertEquals(
      result.issues.map(({ type }) => type),
      callbacks?.issues
    )
  })
}
