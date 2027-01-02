/**
 * The edge cases of the family `meaning-by-position` in the list of
 * `@skmtc/cake-shop` (`cake-shop/edge-cases.json`): a schema that says one
 * thing in one position and another thing in a second position. Examples: a
 * string with `format: binary` in a JSON body, and a `readOnly` property in
 * the schema of a request.
 *
 * The design for these cases is agreed in skmtc#806 and skmtc#807, and the
 * list has it. A test here states what core does:
 *
 * - A string with `format: binary` where the value can only be text is a
 *   plain string, with a `BINARY_IN_TEXT_POSITION` warning
 *   (`ParseContext.toStringFormat`).
 * - The model of a request has no `readOnly` property, and the model of a
 *   response has no `writeOnly` property. A component that both use is two
 *   models, `<Name>Request` and `<Name>Response`
 *   (`extract/splitSchemaForms.ts`).
 *
 * The operation of each case is its site in `cake-shop/full/sites.ts`, which
 * Cake Shop Full is built from too.
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { edgeCases } from '@skmtc/cake-shop/edge-cases'
import { type SiteVersion, sites } from '@skmtc/cake-shop/full/sites'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

type PositionCase = {
  /** The `id` of the case in the list of `@skmtc/cake-shop`. */
  id: string
  /** The models that core makes for the schema of the position, as `toJsonSchema` writes them. */
  expected: unknown[]
}

/** The version that a test parses for a version of the list. */
const PARSED: Record<SiteVersion, string> = { '3.0': '3.0.3', '3.1': '3.1.0', '3.2': '3.2.0' }

/** The file of this test, as the list names it. */
const RECORD = 'core/parse/positionEdgeCases.test.ts'

const text = { type: 'string' }
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

/** An object as `toJsonSchema` writes it: it closes an object that says nothing. */
const closed = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  additionalProperties: false
})

const cases: PositionCase[] = [
  {
    id: 'binary-in-text-position',
    // A JSON body cannot carry a file: the string is a plain string.
    expected: [closed({ file: text })]
  },
  {
    id: 'read-only-required-in-request',
    // The model of the request does not have the property, and does not require it.
    expected: [closed({ label: text })]
  },
  {
    id: 'read-only-in-request',
    // The model of the request does not have the property.
    expected: [closed({ label: text })]
  },
  {
    id: 'write-only-required-in-response',
    // The model of the response does not have the property, and does not require it.
    expected: [closed({ label: text })]
  },
  {
    id: 'write-only-in-response',
    // The model of the response does not have the property.
    expected: [closed({ label: text })]
  },
  {
    id: 'request-and-response-forms',
    // Two models: the request form without the `readOnly` property, and the response form.
    expected: [closed({ label: text }), closed({ id: { type: 'string', readOnly: true }, label: text })]
  },
  {
    id: 'ref-into-schema-with-forms',
    // No component: the response refers to the schema of the request body by
    // its path, and that schema stays in its place.
    expected: []
  },
  {
    id: 'one-sided-component-used-without-side',
    // The component keeps its name and each property, for the schema that no
    // operation uses. The request has its own model, without the property.
    expected: [
      closed({ id: { type: 'string', readOnly: true }, label: text }),
      closed({ held: ref('EdgeCaseOneSidedComponentUsedWithoutSide') }),
      closed({ label: text })
    ]
  },
  {
    id: 'required-of-one-sided-property-in-allof',
    // The model of the request does not have the property, and no list requires it.
    expected: [{ ...closed({ label: text, bark: text }), required: ['bark'] }]
  },
  {
    id: 'one-sided-property-redeclared-in-allof',
    // The document gives two signals about the property, so the model of the request keeps it.
    expected: [closed({ id: { type: 'string', readOnly: true }, label: text, bark: text })]
  },
  {
    id: 'one-sided-discriminator',
    // The discriminator property is never left out: each member has it and requires it.
    expected: [
      {
        oneOf: [
          ref('EdgeCaseOneSidedDiscriminator_oneOf_0'),
          ref('EdgeCaseOneSidedDiscriminator_oneOf_1')
        ]
      },
      {
        ...closed({ kind: { type: 'string', enum: ['dog'], readOnly: true }, bark: text }),
        required: ['kind']
      },
      {
        ...closed({ kind: { type: 'string', enum: ['cat'], readOnly: true }, purr: text }),
        required: ['kind']
      }
    ]
  }
]

const recorded = edgeCases.filter(({ test }) => test === RECORD)

Deno.test('each case of the list that names this file has a case here, and each case here is in the list', () => {
  assertEquals(cases.map(({ id }) => id).sort(), recorded.map(({ id }) => id).sort())
})

for (const { id, expected } of cases) {
  const entry = recorded.find(edgeCase => edgeCase.id === id)
  const site = sites.find(candidate => candidate.id === id)?.document

  if (entry === undefined || site === undefined) {
    continue
  }

  const { title, rules, practice, reading, ticket, versions, issues } = entry

  for (const listed of versions) {
    const version = PARSED[listed]

    Deno.test(`${version} ${title}: ${reading}${ticket === null ? '' : ` (${ticket})`}`, () => {
      const document = { openapi: version, info: { title: 't', version: '1' }, ...site(listed) }
      const context = new ParseContext({
        input: { type: 'oas', value: toDocumentObject(document, `${id}.json`) },
        logger: new log.Logger('test', 'ERROR'),
        silent: true
      })
      const parsed = context.parse(new StackTrail(['TEST']))

      assert(parsed.type === 'oas', 'Expected an OpenAPI document')

      const message = `The rules: ${rules}. Practice: ${practice}.`
      // Through JSON, so that a key with no value is not there.
      const models: unknown = JSON.parse(
        JSON.stringify(
          Object.values(parsed.value.components.schemas).map(schema =>
            toJsonSchema(schema, { resolve: false })
          )
        )
      )

      assertEquals(models, expected, message)
      assertEquals(
        context.issues.map(({ type }) => type),
        issues,
        message
      )
    })
  }
}
