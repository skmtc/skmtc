import { assertEquals } from '@std/assert'
import { Present } from '@/dsl/Nothing.ts'
import { OasHeader } from '@/oas/header/Header.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasParameter } from '@/oas/parameter/Parameter.ts'
import { OasRequestBody } from '@/oas/requestBody/RequestBody.ts'
import { OasString } from '@/oas/string/String.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { OasWebhook } from '@/oas/webhook/Webhook.ts'
import type { DefaultedFlag } from '@/oas/writtenFlags.ts'
import { fillers } from '@/testing/mod.ts'

const FLAGS: string[] = [
  'required',
  'explode',
  'allowEmptyValue',
  'allowReserved',
  'deprecated',
  'nullable',
  'readOnly',
  'writeOnly'
] satisfies DefaultedFlag[]

/** The flags that `JSON.stringify` writes for a node. */
const toWritten = (node: object): object =>
  Object.fromEntries(
    Object.entries(JSON.parse(JSON.stringify(node))).filter(([name, value]) => FLAGS.includes(name) && typeof value === 'boolean')
  )

const parameterFields = { ...fillers.OasParameter, name: 'limit', location: 'query' } as const
const operationFields = { ...fillers.OasOperation, path: '/pets', method: 'get', responses: {} } as const

Deno.test('a flag that is left out holds its default', () => {
  const schema = new OasString(fillers.OasString)
  const parameter = new OasParameter(parameterFields)
  const header = new OasHeader(fillers.OasHeader)

  assertEquals([schema.nullable, schema.readOnly, schema.writeOnly, schema.deprecated], [false, false, false, false])
  assertEquals(
    [parameter.required, parameter.deprecated, parameter.allowEmptyValue, parameter.allowReserved, parameter.explode],
    [false, false, false, false, false]
  )
  assertEquals([header.required, header.deprecated], [false, false])
  assertEquals(new OasRequestBody({ ...fillers.OasRequestBody, content: {} }).required, false)
  assertEquals(new OasOperation(operationFields).deprecated, false)
})

Deno.test('the default of explode depends on the style', () => {
  const toExplode = (style: 'form' | 'cookie' | 'simple' | 'deepObject') =>
    new OasParameter({ ...parameterFields, style: new Present(style) }).explode

  assertEquals([toExplode('form'), toExplode('cookie'), toExplode('simple'), toExplode('deepObject')], [true, true, false, false])
  assertEquals(new OasParameter({ ...parameterFields, style: new Present('form'), explode: false }).explode, false)
})

Deno.test('JSON.stringify leaves out a flag that was left out', () => {
  const nodes = [
    new OasString(fillers.OasString),
    new OasObject(fillers.OasObject),
    new OasUnion({ ...fillers.OasUnion, members: [] }),
    new OasUnknown(fillers.OasUnknown),
    new OasParameter({ ...parameterFields, style: new Present('form') }),
    new OasHeader(fillers.OasHeader),
    new OasRequestBody({ ...fillers.OasRequestBody, content: {} }),
    new OasOperation(operationFields),
    new OasWebhook({ ...fillers.OasWebhook, name: 'petAdded', method: 'post', responses: {} })
  ]

  assertEquals(nodes.map(toWritten), nodes.map(() => ({})))
})

Deno.test('JSON.stringify writes a flag that was given, also when it is the default', () => {
  assertEquals(
    toWritten(new OasString({ ...fillers.OasString, nullable: false, deprecated: true })),
    { nullable: false, deprecated: true }
  )
  assertEquals(toWritten(new OasParameter({ ...parameterFields, required: false })), { required: false })
  assertEquals(toWritten(new OasOperation({ ...operationFields, deprecated: false })), { deprecated: false })
})

Deno.test('a copy of a schema leaves out the flags that the schema leaves out', () => {
  assertEquals(toWritten(new OasString(fillers.OasString).clone()), {})
  assertEquals(toWritten(new OasString({ ...fillers.OasString, deprecated: false }).clone()), { deprecated: false })
})

Deno.test('the required names of an object stay in its JSON', () => {
  assertEquals(JSON.parse(JSON.stringify(new OasObject(fillers.OasObject))).required, [])
})
