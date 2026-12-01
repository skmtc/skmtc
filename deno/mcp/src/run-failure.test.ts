import { assertEquals } from '@std/assert'
import { toRunFailure } from './run-failure.ts'

// A failed run answers 200 with `artifacts: {}`. Without this check the tool
// said "Files generated: " and gave no error.
Deno.test('toRunFailure - gives the message of a RUN_FAILED issue', () => {
  const data = {
    artifacts: {},
    manifest: {
      parseIssues: [
        { type: 'INVALID_SCHEMA', level: 'warning', message: 'a warning' },
        { type: 'RUN_FAILED', level: 'error', message: "File '@/a.ts' was complete" }
      ]
    }
  }

  assertEquals(toRunFailure(data), "File '@/a.ts' was complete")
})

Deno.test('toRunFailure - gives nothing for a run with other issues, or with no manifest', () => {
  const warned = { manifest: { parseIssues: [{ type: 'INVALID_SCHEMA', message: 'a warning' }] } }

  assertEquals(toRunFailure(warned), undefined)
  assertEquals(toRunFailure({ artifacts: {} }), undefined)
  assertEquals(toRunFailure(null), undefined)
})
