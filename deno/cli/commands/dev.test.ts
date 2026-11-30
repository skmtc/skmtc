import { assertEquals } from '@std/assert/equals'
import { shouldIgnore } from '@/commands/dev.ts'
import { toStackConfigName } from '@/lib/stack-config-name.ts'

Deno.test('shouldIgnore - the config that install reads a planned stack with starts no build', () => {
  assertEquals(shouldIgnore(`/app/.skmtc/api/${toStackConfigName()}`), true)
  assertEquals(shouldIgnore('/app/.skmtc/api/deno.json'), false)
})
