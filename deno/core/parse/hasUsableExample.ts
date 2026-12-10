import { isRef } from '@/helpers/refFns.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'

type HasUsableExampleArgs = {
  /** The `examples` map as the document has it */
  examples: Record<string, unknown> | undefined
  /** The fields that give an Example Object its value in this OpenAPI version */
  valueFields: string[]
}

/** Whether an entry of an `examples` map is a `$ref` or has one of `valueFields`. `null` is a value. */
export const hasUsableExample = ({ examples, valueFields }: HasUsableExampleArgs): boolean =>
  Object.values(examples ?? {}).some(
    entry =>
      isRef(entry) ||
      (isPlainObject(entry) && valueFields.some(field => entry[field] !== undefined))
  )
