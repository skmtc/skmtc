import type * as v from 'valibot'
import { assertType, type IsExact } from '@std/testing/types'
import { numberFormat, oasNumberData, type OasNumberData } from '@/oas/number/number-types.ts'

// JSR's fast check needs an explicit type on each exported schema. The
// schemas are annotated with their hand-written types; this pins that the
// annotation is exactly that type, for what a schema reads and gives.
Deno.test('numberFormat and oasNumberData have the types of a number format and OasNumberData', () => {
  assertType<IsExact<v.InferOutput<typeof numberFormat>, 'float' | 'double'>>(true)
  assertType<IsExact<v.InferInput<typeof numberFormat>, 'float' | 'double'>>(true)
  assertType<IsExact<v.InferOutput<typeof oasNumberData>, OasNumberData>>(true)
  assertType<IsExact<v.InferInput<typeof oasNumberData>, OasNumberData>>(true)
})
