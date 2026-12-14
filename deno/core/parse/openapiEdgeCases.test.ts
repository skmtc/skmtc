/**
 * The cases where what the OpenAPI rules say and what API documents mean by it
 * differ, and which of the two core follows. This file is the record: a test
 * that fails here means that a decision changed. Change the case in the same
 * pull request, and say why.
 *
 * The text of each case is in the list of `@skmtc/cake-shop`
 * (`cake-shop/edge-cases.json`): its title, what the rules and practice say,
 * the reading, the issues, the ticket and the count of documents. A case here
 * has the `id` of its entry, the schema and the result. The lint rules of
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

import { assertEquals } from '@std/assert'
import { edgeCases } from '@skmtc/cake-shop/edge-cases'
import { parseBounded } from '@/test/parseBounded.ts'

type Version = '3.0.3' | '3.1.0' | '3.2.0'

type EdgeCase = {
  /** The `id` of the case in the list of `@skmtc/cake-shop`. */
  id: string
  /** The schema `X`, and the schemas it refers to beside `Obj` and `OrNull`. */
  x: (version: Version) => unknown
  /** `X` as `toJsonSchema` writes it; `undefined` when it is removed. */
  expected: unknown
}

/** The version that a test parses for a version of the list. */
const PARSED: Record<string, Version> = { '3.0': '3.0.3', '3.1': '3.1.0', '3.2': '3.2.0' }

/** The file of this test, as the list names it. */
const RECORD = 'core/parse/openapiEdgeCases.test.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }

/** A schema of one type that allows `null`, as the version writes it. */
const orNull = (version: Version, type: string) =>
  version === '3.0.3' ? { type, nullable: true } : { type: [type, 'null'] }

/** An object as `toJsonSchema` writes it: it closes an object that says nothing. */
const closed = (properties: Record<string, unknown>) => ({ type: 'object', properties, additionalProperties: false })

const cases: EdgeCase[] = [
  {
    id: 'nullable-beside-single-allof',
    x: () => ({ nullable: true, allOf: [ref('Obj')] }),
    expected: { ...ref('Obj'), nullable: true }
  },
  {
    id: 'allof-one-member-allows-null',
    x: () => ({ allOf: [ref('OrNull'), { type: 'object', properties: { b: text } }] }),
    expected: { ...closed({ a: text, b: text }), nullable: true }
  },
  {
    id: 'type-beside-kept-ref-to-nullable',
    x: () => ({ type: 'object', properties: { self: { allOf: [ref('X'), ref('Loop'), { type: 'object' }] } } }),
    expected: {
      ...closed({}),
      properties: { self: { allOf: [ref('X'), ref('Loop'), { type: 'object', additionalProperties: false }] } }
    }
  },
  {
    id: 'nullable-enum-without-null',
    x: version => ({ ...orNull(version, 'string'), enum: ['a'] }),
    expected: { type: 'string', nullable: true, enum: ['a'] }
  },
  {
    id: 'enum-null-without-nullable',
    // Only the null member is removed, with a warning. The schema is not
    // nullable. skmtc#399 asks for the practice reading instead.
    x: () => ({ type: 'string', enum: ['a', null] }),
    expected: { type: 'string', enum: ['a'] },
  },
  {
    id: 'integer-enum-of-strings',
    // The whole enum is removed, so any integer is valid.
    x: () => ({ type: 'integer', enum: ['1', '2'] }),
    expected: { type: 'integer' },
  },
  {
    id: 'nullable-beside-ref-3-0',
    x: () => ({ ...ref('Obj'), nullable: true }),
    expected: ref('Obj'),
  },
  {
    id: 'nullable-beside-ref-3-1',
    x: () => ({ ...ref('Obj'), nullable: true }),
    expected: { ...ref('Obj'), nullable: true }
  },
  {
    id: 'nullable-beside-type-3-1',
    x: () => ({ type: 'string', nullable: true }),
    expected: { type: 'string', nullable: true }
  },
  {
    id: 'null-type-member-3-0',
    // The member is left out with no issue, so null is lost.
    x: () => ({ oneOf: [ref('Obj'), { type: 'null' }] }),
    expected: ref('Obj')
  },
  {
    id: 'type-list-3-0',
    // Any value is valid, with no issue.
    x: () => ({ type: ['string', 'integer'] }),
    expected: {}
  },
  {
    id: 'properties-without-type-3-0',
    x: () => ({ properties: { a: text } }),
    expected: closed({ a: text }),
  },
  {
    id: 'properties-without-type-3-1',
    x: () => ({ properties: { a: text } }),
    expected: closed({ a: text })
  },
  {
    id: 'items-without-type',
    x: () => ({ items: text }),
    expected: { type: 'array', items: text },
  },
  {
    id: 'string-keyword-without-type',
    // The keyword is lost, with an issue.
    x: () => ({ pattern: 'a' }),
    expected: {},
  },
  {
    id: 'required-without-type',
    // The keyword is lost, with an issue.
    x: () => ({ required: ['a'] }),
    expected: {},
  },
  {
    id: 'required-boolean',
    x: () => ({ type: 'object', properties: { a: { type: 'string', required: true } } }),
    expected: closed({ a: text }),
  },
  {
    id: 'default-string-on-number',
    x: () => ({ type: 'integer', default: '1' }),
    expected: { type: 'integer' },
  },
  {
    id: 'const-3-0',
    x: () => ({ type: 'string', const: 'a' }),
    expected: text,
  },
  {
    id: 'numeric-exclusive-minimum-3-0',
    x: () => ({ type: 'number', exclusiveMinimum: 1 }),
    expected: undefined,
  },
  {
    id: 'additional-properties-false-beside-merging-allof',
    x: () => ({ allOf: [ref('Obj'), { type: 'object', properties: { b: text } }], additionalProperties: false }),
    expected: closed({ a: text, b: text })
  },
  {
    id: 'additional-properties-false-beside-kept-ref-allof',
    // Neither: it closes the member that the others merge into, with their properties.
    x: () => ({ allOf: [ref('Base'), { type: 'object', properties: { b: text } }], additionalProperties: false }),
    expected: { allOf: [ref('Base'), closed({ b: text })] }
  },
  {
    id: 'type-beside-single-allof-same-type',
    x: () => ({ type: 'object', properties: { self: { type: 'object', nullable: true, allOf: [ref('X')] } } }),
    expected: closed({ self: { ...ref('X'), nullable: true } })
  },
  {
    id: 'type-beside-single-anyof-same-type',
    // The same schema as the case above in another spelling, with another result.
    x: () => ({ type: 'object', properties: { self: { type: 'object', nullable: true, anyOf: [ref('X')] } } }),
    expected: closed({
      self: { nullable: true, allOf: [{ type: 'object', additionalProperties: false }, ref('X')] }
    })
  },
  {
    id: 'type-beside-single-allof-to-nullable',
    // A ref, so null is valid. The two-member spelling excludes it: see the type beside a kept ref.
    x: () => ({ type: 'object', allOf: [ref('OrNull')] }),
    expected: ref('OrNull')
  },
  {
    id: 'narrowing-type-beside-single-allof',
    // The type is left out when the ref resolves, and reported as skipped.
    x: () => ({ type: 'integer', allOf: [ref('Num')] }),
    expected: ref('Num')
  },
  {
    id: 'not',
    // The policy `parse.not: strict`. `notSystem.test.ts` has the other setting.
    x: () => ({ type: 'string', not: { type: 'string', enum: ['a'] } }),
    expected: undefined
  },
  {
    id: 'keyword-with-no-form',
    x: () => ({ type: 'object', patternProperties: { '^a': text } }),
    expected: { type: 'object', additionalProperties: false }
  },
  {
    id: 'discriminator-without-union',
    x: () => ({ type: 'object', properties: { kind: text }, discriminator: { propertyName: 'kind' } }),
    expected: closed({ kind: text })
  },
  {
    id: 'unevaluated-properties-beside-allof',
    x: () => ({ allOf: [ref('Obj')], unevaluatedProperties: false }),
    expected: ref('Obj')
  },
  {
    id: 'default-null-not-nullable',
    x: () => ({ type: 'integer', default: null }),
    expected: { type: 'integer' }
  }
]

const recorded = edgeCases.filter(({ test }) => test === RECORD)

Deno.test('each case of the list that names this file has a case here, and each case here is in the list', () => {
  const here = [...cases.map(({ id }) => id), 'callbacks'].sort()

  assertEquals(here, recorded.map(({ id }) => id).sort())
})

for (const { id, x, expected } of cases) {
  const entry = recorded.find(edgeCase => edgeCase.id === id)

  if (entry === undefined) {
    continue
  }

  const { title, rules, practice, reading, ticket, versions, issues } = entry

  for (const version of versions.map(listed => PARSED[listed])) {
    Deno.test(`${version} ${title}: ${reading}${ticket === null ? '' : ` (${ticket})`}`, async () => {
      const result = await parseBounded({
        openapi: version,
        schemas: {
          X: x(version),
          Obj: { type: 'object', properties: { a: text } },
          OrNull: { ...orNull(version, 'object'), properties: { a: text } },
          Loop: { ...orNull(version, 'object'), properties: { x: ref('X') } },
          Base: { type: 'object', properties: { x: ref('X') } },
          Num: { type: 'number' }
        }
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

for (const version of (callbacks?.versions ?? []).map(listed => PARSED[listed])) {
  Deno.test(`${version} ${callbacks?.title}: core does not read them (${callbacks?.reading})`, async () => {
    const responses = { '200': { description: 'ok' } }
    const result = await parseBounded({
      openapi: version,
      schemas: {},
      paths: {
        '/cakes': {
          post: { responses, callbacks: { onBaked: { '{$request.body#/url}': { post: { responses } } } } }
        }
      }
    })

    assertEquals(
      result.issues.map(({ type }) => type),
      callbacks?.issues
    )
  })
}
