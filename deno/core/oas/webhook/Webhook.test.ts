/**
 * Coverage for the OasWebhook receiver-semantic helpers — `toPayload` /
 * `toPayloadSchema` (the received payload), `toParams` (inbound params), and
 * `toAckResponse` / `toAckResponseCode` (the ack the handler returns).
 *
 * Webhooks are built by parsing a `webhooks` fragment (the same path
 * generators consume) rather than hand-constructing the sub-component tree.
 */

import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { assert, assertEquals } from '@std/assert'
import { toWebhooksV3 } from '@/parse/v3-1/webhook/toWebhooksV3.ts'
import { mockParseContext } from '@/test/mockParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasString } from '@/oas/string/String.ts'

const webhook = (pathItem: OpenAPIV3.PathItemObject) =>
  toWebhooksV3({
    webhooks: { hook: pathItem },
    stackTrail: new StackTrail(['TEST']),
    context: mockParseContext
  })[0]

Deno.test('OasWebhook - toPayload / toPayloadSchema return the received body', () => {
  // A parse of a whole document: the parser makes the schema of the body a component.
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: toDocumentObject(
        {
          openapi: '3.1.0',
          info: { title: 'Hooks', version: '1.0.0' },
          paths: {},
          webhooks: {
            hook: {
              post: {
                requestBody: { content: { 'application/json': { schema: { type: 'string' } } } },
                responses: { '200': { description: 'ok' } }
              }
            }
          }
        },
        'the document'
      )
    },
    logger: log.getLogger(),
    silent: true
  })

  const [hook] = context.parse(new StackTrail(['parse'])).value.webhooks

  assert(Present.is(hook.toPayload()))
  const schema = hook.toPayloadSchema()
  assert(Present.is(schema), 'the body has a schema')
  assert(schema.inner.isRef(), 'the schema of the body is a ref')
  assert(schema.inner.resolve() instanceof OasString, 'the ref holds the schema of the body')
  // A media type the body does not carry → `nothing`.
  assertEquals(hook.toPayloadSchema('application/xml'), nothing)
})

Deno.test('OasWebhook - toPayload* is nothing when there is no body', () => {
  const hook = webhook({ post: { responses: { '204': { description: 'no content' } } } })

  assertEquals(hook.toPayload(), nothing)
  assertEquals(hook.toPayloadSchema(), nothing)
})

Deno.test('OasWebhook - toParams resolves inbound params and filters by location', () => {
  const hook = webhook({
    post: {
      parameters: [
        { name: 'X-Signature', in: 'header', schema: { type: 'string' } },
        { name: 'tenant', in: 'query', schema: { type: 'string' } }
      ],
      responses: { '200': { description: 'ok' } }
    }
  })

  assertEquals(hook.toParams().length, 2)
  const headers = hook.toParams(['header'])
  assertEquals(headers.length, 1)
  assertEquals(headers[0].name, 'X-Signature')
  assertEquals(headers[0].location, 'header')
  assertEquals(hook.toParams(['cookie']).length, 0)
})

Deno.test("OasWebhook - toParams includes the path item's parameters", () => {
  const hook = webhook({
    // A signature header declared once for every method of the webhook.
    parameters: [
      { name: 'X-Signature', in: 'header', schema: { type: 'string' } },
      { name: 'tenant', in: 'query', description: 'shared', schema: { type: 'string' } }
    ],
    post: {
      parameters: [{ name: 'tenant', in: 'query', description: 'own', schema: { type: 'string' } }],
      responses: { '200': { description: 'ok' } }
    }
  })

  assertEquals(
    hook.toParams().map(({ name, description }) => [name, description]),
    [
      ['X-Signature', nothing],
      ['tenant', new Present('own')]
    ]
  )
})

Deno.test('OasWebhook - toAckResponseCode picks the lowest 2xx the handler returns', () => {
  const hook = webhook({
    post: {
      responses: {
        '202': { description: 'accepted' },
        '200': { description: 'ok' },
        '500': { description: 'error' }
      }
    }
  })

  assertEquals(hook.toAckResponseCode(), new Present('200'))
  assert(Present.is(hook.toAckResponse()))
})

Deno.test('OasWebhook - toAckResponseCode resolves a 2XX range key (the remote.com case)', () => {
  // remote.com's 108 webhooks all declare only `2XX`; a range key must resolve.
  const hook = webhook({ post: { responses: { '2XX': { description: 'accepted' } } } })

  assertEquals(hook.toAckResponseCode(), new Present('2XX'))
  assert(Present.is(hook.toAckResponse()))
})

Deno.test('OasWebhook - toAckResponseCode falls back to default, else nothing', () => {
  const withDefault = webhook({ post: { responses: { default: { description: 'ack' } } } })
  assertEquals(withDefault.toAckResponseCode(), new Present('default'))

  const noAck = webhook({ post: { responses: { '404': { description: 'not found' } } } })
  assertEquals(noAck.toAckResponseCode(), nothing)
  assertEquals(noAck.toAckResponse(), nothing)
})
