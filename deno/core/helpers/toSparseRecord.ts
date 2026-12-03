/** An index above any status code, and still an array index (the largest is 2 ** 32 - 2). */
const SPARSE_INDEX = '4294967294'

/** The largest array index, as a number. */
const MAX_INDEX = Number(SPARSE_INDEX)

/**
 * An empty record that keeps keys like HTTP status codes (`'200'`, `'500'`)
 * small in memory.
 *
 * V8 stores a key that reads as an integer as an array element. A record
 * built by assignment then holds an array as long as its largest key: about
 * 5 KB for `{ 200, 400, 500 }`, against 0.4 KB for the same record from
 * `JSON.parse`. Setting one very large index first makes V8 store the
 * elements sparsely; deleting it leaves the record empty and sparse. Keys,
 * their order and every read behave as in a plain `{}`.
 *
 * The sparse storage costs about 150 bytes, so a record with no such key is
 * smaller as `{}`: see {@link toRecordForKeys}.
 */
export const toSparseRecord = <T>(): Record<string, T> => {
  const record: Record<string, T> = {}

  Reflect.set(record, SPARSE_INDEX, undefined)
  Reflect.deleteProperty(record, SPARSE_INDEX)

  return record
}

/** Whether V8 stores `key` as an array element: a canonical integer from 0 to 2 ** 32 - 2. */
export const isArrayIndex = (key: string): boolean =>
  /^(0|[1-9]\d*)$/.test(key) && Number(key) <= MAX_INDEX

/**
 * An empty record for `keys`: sparse ({@link toSparseRecord}) when one of
 * them is an array index, such as a status code, and a plain `{}` when none
 * is, such as `default`, `2XX` or a component name.
 */
export const toRecordForKeys = <T>(keys: readonly string[]): Record<string, T> =>
  keys.some(isArrayIndex) ? toSparseRecord<T>() : {}
