import type { LintResult } from '@/protocol'

const VERSION_KEY = /(?:^|[\s{,])["']?(?:openapi|swagger)["']?\s*:\s*["']?\d/

/**
 * Whether a document may be an OpenAPI document, so that the many JSON and
 * YAML files that are not never reach the linter.
 */
export const mayBeOpenApi = (text: string): boolean => VERSION_KEY.test(text)

/** The linter's result for a document that is not an OpenAPI document. */
export const isNotOpenApi = (results: LintResult[]): boolean =>
  results.some(({ code }) => code === 'unrecognized-format')

const RULE_DOCS = 'https://github.com/stoplightio/spectral/blob/develop/docs/reference/openapi-rules.md'

/** Results that come from reading the document or the ruleset, which no rule describes. */
const NOT_RULES = new Set(['parser', 'invalid-ref', 'unrecognized-format', 'ruleset'])

/** Rules whose heading in Spectral's documentation has another name. */
const HEADINGS = new Map([
  ['oas3-callbacks-in-callbacks', 'oas3_callbacks_in_callbacks'],
  ['no-$ref-siblings', 'no-ref-siblings']
])

/** Where a rule is documented. */
export const getRuleDocs = (code: string): string | undefined => {
  if (NOT_RULES.has(code)) return undefined
  return `${RULE_DOCS}#${(HEADINGS.get(code) ?? code).toLowerCase()}`
}
