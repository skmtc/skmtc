/**
 * The reserved words of Java: its keywords, the three literals and the
 * underscore. None of them can be a name.
 */
export const javaKeywords: ReadonlySet<string> = new Set([
  '_',
  'abstract',
  'assert',
  'boolean',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'continue',
  'default',
  'do',
  'double',
  'else',
  'enum',
  'extends',
  'false',
  'final',
  'finally',
  'float',
  'for',
  'goto',
  'if',
  'implements',
  'import',
  'instanceof',
  'int',
  'interface',
  'long',
  'native',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'short',
  'static',
  'strictfp',
  'super',
  'switch',
  'synchronized',
  'this',
  'throw',
  'throws',
  'transient',
  'true',
  'try',
  'void',
  'volatile',
  'while'
])

/**
 * The methods of `Object` that take no argument. Java refuses a record
 * component of one of these names, because its accessor would be that
 * method. `equals` is not here: its accessor takes no argument and is
 * another method.
 */
export const javaObjectMethods: ReadonlySet<string> = new Set([
  'clone',
  'finalize',
  'getClass',
  'hashCode',
  'notify',
  'notifyAll',
  'toString',
  'wait'
])
