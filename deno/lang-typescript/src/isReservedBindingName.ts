/**
 * The words a module cannot use as a binding name: the keywords, the strict
 * mode reserved words, `eval`, `arguments`, `await` and `enum`.
 *
 * https://tc39.es/ecma262/#sec-keywords-and-reserved-words
 */
const reservedBindingNames: ReadonlySet<string> = new Set([
  // Keywords, reserved everywhere.
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  // Reserved in strict mode code.
  'implements',
  'interface',
  'let',
  'package',
  'private',
  'protected',
  'public',
  'static',
  'yield',
  // Not a binding name in strict mode code.
  'arguments',
  'eval',
  // `await` is reserved in a module, `enum` everywhere.
  'await',
  'enum'
])

/** Whether `name` is a reserved word that generated modules cannot bind. */
export const isReservedBindingName = (name: string): boolean => reservedBindingNames.has(name)
