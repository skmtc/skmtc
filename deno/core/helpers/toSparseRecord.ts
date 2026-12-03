/** An index above any status code, and still an array index (the largest is 2 ** 32 - 2). */
const SPARSE_INDEX = '4294967294'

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
 */
export const toSparseRecord = <T>(): Record<string, T> => {
  const record: Record<string, T> = {}

  Reflect.set(record, SPARSE_INDEX, undefined)
  Reflect.deleteProperty(record, SPARSE_INDEX)

  return record
}
