import { mockParseContext } from '@/test/mockParseContext.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toTagsV3 } from './toTagsV3.ts'
import { assertEquals } from '@std/assert/equals'
import { OasTag } from '@/oas/tag/Tag.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('toTagsV3 - basic tags', () => {
  const stackTrail = new StackTrail(['TEST'])
  const tags: OpenAPIV3.TagObject[] = [{ name: 'users' }]
  const oasTags = toTagsV3({ tags, stackTrail, context: mockParseContext })

  assertEquals(oasTags, [new OasTag({ ...fillers.OasTag, name: 'users' })])
})
