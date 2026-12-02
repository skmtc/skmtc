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
 * The type names that Rust code reads with no path: the names of the
 * prelude, and the names that generated files import from `std` and from
 * `serde`. A type of the document with one of these names would hide it
 * in each file that declares or imports the type, so
 * {@link import('@/src/RsName.ts').RsName.toPascal} gives it a trailing
 * underscore.
 */
export const rustReservedTypeNames: ReadonlySet<string> = new Set([
  'Box',
  'Deserialize',
  'Err',
  'HashMap',
  'None',
  'Ok',
  'Option',
  'Result',
  'Serialize',
  'Some',
  'String',
  'Vec'
])

/**
 * The crates that every Rust toolchain has. A `use` of one of them is in
 * the first group of a file.
 */
export const rustStandardCrates: ReadonlySet<string> = new Set(['alloc', 'core', 'std'])
