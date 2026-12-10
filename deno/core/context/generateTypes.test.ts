import type * as v from 'valibot'
import { assertType, type IsExact } from '@std/testing/types'
import { oasIssueType, type OasIssueType } from '@/context/generateTypes.ts'

// JSR's fast check needs an explicit type on each exported schema. The
// schemas are annotated with their hand-written types; this pins that the
// annotation is exactly that type, for what a schema reads and gives.
Deno.test('oasIssueType has the type OasIssueType', () => {
  assertType<IsExact<v.InferOutput<typeof oasIssueType>, OasIssueType>>(true)
  assertType<IsExact<v.InferInput<typeof oasIssueType>, OasIssueType>>(true)
})
