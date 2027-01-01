/**
 * The edge cases of the family `meaning-by-position` in the list of
 * `@skmtc/cake-shop` (`cake-shop/edge-cases.json`): a schema that says one
 * thing in one position and another thing in a second position. Examples: a
 * string with `format: binary` in a JSON body, and a `readOnly` property in
 * the schema of a request.
 *
 * The design for these cases is agreed in skmtc#806 and skmtc#807, and the
 * list has it. Core does not have the change yet. Until it does, a test here
 * states what core does today: one model for the schema of a position, with
 * each property and each keyword as the document has them, and no issue. It
 * is no reason to keep the result. The change to core changes `expected` in
 * each case here, and the issues of the list.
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
  /** The one model that core makes for the schema of the position, as `toJsonSchema` writes it. */
  expected?: unknown
  /** Each model that core makes, in order, for a case with more models than one, or with none. */
  models?: unknown[]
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
    // Today the string stays a string with the format, in a JSON body.
    expected: closed({ file: { type: 'string', format: 'binary' } })
  },
  {
    id: 'read-only-required-in-request',
    // Today the model of the request has the property, and requires it.
    expected: { ...closed({ id: { type: 'string', readOnly: true }, label: text }), required: ['id'] }
  },
  {
    id: 'read-only-in-request',
    // Today the model of the request has the property.
    expected: closed({ id: { type: 'string', readOnly: true }, label: text })
  },
  {
    id: 'write-only-required-in-response',
    // Today the model of the response has the property, and requires it.
    expected: {
      ...closed({ password: { type: 'string', writeOnly: true }, label: text }),
      required: ['password']
    }
  },
  {
    id: 'write-only-in-response',
    // Today the model of the response has the property.
    expected: closed({ password: { type: 'string', writeOnly: true }, label: text })
  },
  {
    id: 'request-and-response-forms',
    // One model with the name of the component, for the request and the response.
    expected: closed({ id: { type: 'string', readOnly: true }, label: text })
  },
  {
    id: 'ref-into-schema-with-forms',
    // Today core makes no model for the body: the response refers to the
    // schema of the body by its path, and core keeps that schema in its place.
    models: []
  },
  {
    id: 'one-sided-component-used-without-side',
    // Today the component keeps each property, and the request has no model of its own.
    models: [
      closed({ id: { type: 'string', readOnly: true }, label: text }),
      closed({ held: ref('EdgeCaseOneSidedComponentUsedWithoutSide') })
    ]
  },
  {
    id: 'required-of-one-sided-property-in-allof',
    // Today the model of the request has the property, and requires it.
    expected: {
      ...closed({ id: { type: 'string', readOnly: true }, label: text, bark: text }),
      required: ['id', 'bark']
    }
  },
  {
    id: 'one-sided-property-redeclared-in-allof',
    // Today the model of the request has the property, with the keyword.
    expected: closed({ id: { type: 'string', readOnly: true }, label: text, bark: text })
  },
  {
    id: 'one-sided-discriminator',
    // Today each member has the property and requires it, as the design says too.
    models: [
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

for (const { id, expected, models: expectedModels = [expected] } of cases) {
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

      assertEquals(models, expectedModels, message)
      assertEquals(
        context.issues.map(({ type }) => type),
        issues,
        message
      )
    })
  }
}
