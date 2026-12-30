import { assertEquals } from '@std/assert'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasTag } from '@/oas/tag/Tag.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('OasTag and OasInfo - extension fields that the document leaves out are an empty record', () => {
  assertEquals(new OasTag({ ...fillers.OasTag, name: 'a' }).extensionFields, {})
  assertEquals(new OasInfo({ ...fillers.OasInfo, title: 't', version: '1' }).extensionFields, {})
  assertEquals(new OasTag({ ...fillers.OasTag, name: 'a', extensionFields: { 'x-a': 1 } }).extensionFields, { 'x-a': 1 })
})
