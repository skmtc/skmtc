/**
 * Python's reserved keywords: the names that can never be an identifier.
 * The soft keywords (`match`, `case`, `type`, `_`) are legal identifiers
 * and are not in this set.
 */
export const pyKeywords: ReadonlySet<string> = new Set([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield'
])

/**
 * Whether `name` has the form of a Python identifier. ASCII only: Python
 * accepts more of Unicode, and generated code does not need it. A keyword
 * has this form too, so test {@link pyKeywords} as well where it matters.
 */
export const isPyIdentifierName = (name: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
