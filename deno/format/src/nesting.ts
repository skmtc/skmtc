/** The most parentheses inside each other that oxfmt formats in a short time. */
const MAX_PARENTHESES = 10

/** The most brackets of any kind. Far above this, oxfmt runs out of memory. */
const MAX_BRACKETS = 1000

// Strings and comments match first, so that a bracket in one does not count.
const stringsCommentsAndBrackets =
  /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\/|[()[\]{}]/g

/**
 * Throws for a file that nests too deep for oxfmt. The oxfmt in
 * `@wasm-fmt/oxc_fmt` 0.2.10 takes four times as long for each call inside a
 * call: 50 ms for 10, 3 seconds for 13. Nothing can stop it once it runs, so
 * one file could stop a server. oxfmt 0.84.0 does not have this problem.
 */
export const assertShallow = (content: string): void => {
  let parentheses = 0
  let brackets = 0

  for (const [token] of content.matchAll(stringsCommentsAndBrackets)) {
    if (token === '(') parentheses++
    if (token === ')') parentheses = Math.max(0, parentheses - 1)
    if (token === '(' || token === '[' || token === '{') brackets++
    if (token === ')' || token === ']' || token === '}') brackets = Math.max(0, brackets - 1)

    if (parentheses > MAX_PARENTHESES) {
      throw new Error(`more than ${MAX_PARENTHESES} parentheses inside each other`)
    }
    if (brackets > MAX_BRACKETS) {
      throw new Error(`more than ${MAX_BRACKETS} brackets inside each other`)
    }
  }
}
