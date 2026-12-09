/** One step into a document: the key of an object, or the index of an array. */
export type PathStep = string | number

const escapes: Record<string, string> = {
  '\b': '\\b',
  '\f': '\\f',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  "'": "\\'",
  '\\': '\\\\'
}

// deno-lint-ignore no-control-regex
const unsafe = /[\u0000-\u001f'\\]/g

const toEscaped = (char: string): string =>
  escapes[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`

const toSelector = (step: PathStep): string =>
  typeof step === 'number' ? `[${step}]` : `['${step.replace(unsafe, toEscaped)}']`

/**
 * The normalized JSONPath (RFC 9535, section 2.7) of one place in a
 * document: `$['paths']['/users']['get']`. It selects that place and no
 * other, whatever characters its keys have.
 */
export const toJsonPath = (steps: readonly PathStep[]): string => `$${steps.map(toSelector).join('')}`
