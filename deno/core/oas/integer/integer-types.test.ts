import type * as v from 'valibot'
import { assertType, type IsExact } from '@std/testing/types'
import { oasIntegerData, type OasIntegerData } from '@/oas/integer/integer-types.ts'

// JSR's fast check needs an explicit type on each exported schema. The
// schemas are annotated with their hand-written types; this pins that the
// annotation is exactly that type, for what a schema reads and gives.
Deno.test('oasIntegerData has the type OasIntegerData', () => {
  assertType<IsExact<v.InferOutput<typeof oasIntegerData>, OasIntegerData>>(true)
  assertType<IsExact<v.InferInput<typeof oasIntegerData>, OasIntegerData>>(true)
})
