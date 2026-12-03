/**
 * The keywords of Scala 3. A name that is one of them is written in
 * backticks: `` `type` ``.
 *
 * The soft keywords (`as`, `derives`, `end`, `extension`, `infix`,
 * `inline`, `opaque`, `open`, `transparent`, `using`) are not here: each
 * of them is a name where a name is written.
 */
export const scalaKeywords: ReadonlySet<string> = new Set([
  'abstract',
  'case',
  'catch',
  'class',
  'def',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'final',
  'finally',
  'for',
  'given',
  'if',
  'implicit',
  'import',
  'lazy',
  'macro',
  'match',
  'new',
  'null',
  'object',
  'override',
  'package',
  'private',
  'protected',
  'return',
  'sealed',
  'super',
  'then',
  'this',
  'throw',
  'trait',
  'true',
  'try',
  'type',
  'val',
  'var',
  'while',
  'with',
  'yield',
])

/**
 * The members of every case class that a field cannot have the name of.
 * The compiler refuses `case class Pet(notify: Boolean)`: the field would
 * override a method of `Object` or of `Product`. Backticks do not help,
 * because the name stays the same.
 */
export const scalaMemberNames: ReadonlySet<string> = new Set([
  'clone',
  'finalize',
  'hashCode',
  'notify',
  'notifyAll',
  'productArity',
  'productElementNames',
  'productIterator',
  'productPrefix',
  'toString',
  'wait',
])
