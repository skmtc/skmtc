import type * as v from 'valibot'
import { assertType, type IsExact } from '@std/testing/types'
import { oasStringData, type OasStringData } from '@/oas/string/string-types.ts'

// JSR's fast check needs an explicit type on each exported schema. The
// schemas are annotated with their hand-written types; this pins that the
// annotation is exactly that type, for what a schema reads and gives.
Deno.test('oasStringData has the type OasStringData', () => {
  assertType<IsExact<v.InferOutput<typeof oasStringData>, OasStringData>>(true)
  assertType<IsExact<v.InferInput<typeof oasStringData>, OasStringData>>(true)
})
