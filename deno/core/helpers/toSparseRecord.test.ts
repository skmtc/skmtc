import { assertEquals } from '@std/assert/equals'
import { isArrayIndex, toRecordForKeys, toSparseRecord } from '@/helpers/toSparseRecord.ts'

Deno.test('toSparseRecord - starts empty', () => {
  assertEquals(Object.keys(toSparseRecord()), [])
})

Deno.test('toSparseRecord - keeps keys and their order as a plain object does', () => {
  const sparse = toSparseRecord<number>()
  const plain: Record<string, number> = {}

  for (const [key, value] of [
    ['500', 1],
    ['default', 2],
    ['200', 3],
    ['4XX', 4]
  ] as const) {
    sparse[key] = value
    plain[key] = value
  }

  assertEquals(Object.entries(sparse), Object.entries(plain))
  assertEquals(JSON.stringify(sparse), JSON.stringify(plain))
})

Deno.test('isArrayIndex - status codes are array indexes', () => {
  assertEquals(['0', '200', '404', '4294967294'].map(isArrayIndex), [true, true, true, true])
})

Deno.test('isArrayIndex - other keys are not', () => {
  assertEquals(
    ['default', '2XX', 'NotFound', '0200', '-1', '1.5', '4294967295', ''].map(isArrayIndex),
    [false, false, false, false, false, false, false, false]
  )
})

Deno.test('toRecordForKeys - starts empty, with or without an array index', () => {
  assertEquals(Object.keys(toRecordForKeys(['200', 'default'])), [])
  assertEquals(Object.keys(toRecordForKeys(['NotFound'])), [])
})

// V8 reports the element storage only through natives syntax, which needs a
// start-up flag, so the check runs in a child process.
const STORAGE_PROBE = `
import { toRecordForKeys, toSparseRecord } from '${import.meta.resolve('./toSparseRecord.ts')}'
const isSparse = new Function('o', 'return %HasDictionaryElements(o)')
console.log(JSON.stringify([
  isSparse({}),
  isSparse(toSparseRecord()),
  isSparse(toRecordForKeys(['200', 'default'])),
  isSparse(toRecordForKeys(['NotFound', 'default', '2XX']))
]))
`

Deno.test('toRecordForKeys - sparse only when a key is an array index', async () => {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ['eval', '--v8-flags=--allow-natives-syntax', STORAGE_PROBE],
    stdout: 'piped',
    stderr: 'piped'
  }).output()
  const decoder = new TextDecoder()

  assertEquals(code, 0, decoder.decode(stderr))
  assertEquals(JSON.parse(decoder.decode(stdout)), [false, true, true, false])
})
