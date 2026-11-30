import {
  isKeyword,
  isStrictBindReservedWord
} from '@/vendor/babel-helper-validator-identifier/keyword.ts'

/**
 * Whether `name` is a reserved word that generated modules cannot bind: a
 * keyword, a strict mode reserved word, `eval`, `arguments`, `await` or `enum`.
 * The lists are Babel's.
 *
 * https://tc39.es/ecma262/#sec-keywords-and-reserved-words
 */
export const isReservedBindingName = (name: string): boolean => {
  return isKeyword(name) || isStrictBindReservedWord(name, true)
}
