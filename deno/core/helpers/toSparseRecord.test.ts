import { assertEquals } from '@std/assert/equals'
import { toSparseRecord } from './toSparseRecord.ts'

Deno.test('toSparseRecord - starts empty', () => {
  assertEquals(Object.keys(toSparseRecord()), [])
})

Deno.test('toSparseRecord - keeps keys and their order as a plain object does', () => {
  const sparse = toSparseRecord<number>()
  const plain: Record<string, number> = {}

  for (const [key, value] of [['500', 1], ['default', 2], ['200', 3], ['4XX', 4]] as const) {
    sparse[key] = value
    plain[key] = value
  }

  assertEquals(Object.entries(sparse), Object.entries(plain))
  assertEquals(JSON.stringify(sparse), JSON.stringify(plain))
})
