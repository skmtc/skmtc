import type * as v from 'valibot'
import { assertType, type IsExact } from '@std/testing/types'
import { logLine, logLineIssue, logLineLevel, type LogLine, type LogLineIssue, type LogLineLevel } from '@/types/LogLine.ts'

// JSR's fast check needs an explicit type on each exported schema. The
// schemas are annotated with their hand-written types; this pins that the
// annotation is exactly that type, for what a schema reads and gives.
Deno.test('LogLine schemas have the types of LogLine, LogLineIssue and LogLineLevel', () => {
  assertType<IsExact<v.InferOutput<typeof logLine>, LogLine>>(true)
  assertType<IsExact<v.InferInput<typeof logLine>, LogLine>>(true)
  assertType<IsExact<v.InferOutput<typeof logLineIssue>, LogLineIssue>>(true)
  assertType<IsExact<v.InferInput<typeof logLineIssue>, LogLineIssue>>(true)
  assertType<IsExact<v.InferOutput<typeof logLineLevel>, LogLineLevel>>(true)
  assertType<IsExact<v.InferInput<typeof logLineLevel>, LogLineLevel>>(true)
})
