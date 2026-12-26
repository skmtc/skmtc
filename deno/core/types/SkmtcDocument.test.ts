import { assertEquals, assertStrictEquals } from '@std/assert'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { toOasParsedDocument, type SkmtcProtocol } from '@/types/SkmtcDocument.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('SkmtcParsedDocument - toOasParsedDocument wraps an OasDocument', () => {
  const oas = new OasDocument({
    openapi: '3.0.0',
    info: new OasInfo({ ...fillers.OasInfo, title: 'X', version: '1.0.0' }),
    operations: []
  })

  const wrapped = toOasParsedDocument(oas)

  assertEquals(wrapped.type, 'oas')
  assertStrictEquals(wrapped.value, oas)
})

Deno.test('SkmtcParsedDocument - SkmtcProtocol is oas', () => {
  const protocols: SkmtcProtocol[] = ['oas']
  assertEquals(protocols.length, 1)
})
