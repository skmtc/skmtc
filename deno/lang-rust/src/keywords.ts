/**
 * The keywords of Rust, strict and reserved, for every edition up to
 * 2024. None of them can be a name as it is.
 */
export const rustKeywords: ReadonlySet<string> = new Set([
  'abstract',
  'as',
  'async',
  'await',
  'become',
  'box',
  'break',
  'const',
  'continue',
  'crate',
  'do',
  'dyn',
  'else',
  'enum',
  'extern',
  'false',
  'final',
  'fn',
  'for',
  'gen',
  'if',
  'impl',
  'in',
  'let',
  'loop',
  'macro',
  'match',
  'mod',
  'move',
  'mut',
  'override',
  'priv',
  'pub',
  'ref',
  'return',
  'self',
  'Self',
  'static',
  'struct',
  'super',
  'trait',
  'true',
  'try',
  'type',
  'typeof',
  'unsafe',
  'unsized',
  'use',
  'virtual',
  'where',
  'while',
  'yield'
])

/**
 * The keywords that have no raw form: Rust refuses `r#self`. Each of them
 * is a part of a path.
 */
export const rustPathKeywords: ReadonlySet<string> = new Set(['crate', 'self', 'Self', 'super'])

/**
 * The crates that every Rust toolchain has. A `use` of one of them is in
 * the first group of a file.
 */
export const rustStandardCrates: ReadonlySet<string> = new Set(['alloc', 'core', 'std'])
