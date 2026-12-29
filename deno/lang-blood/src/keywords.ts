/**
 * The words that Blood 0.0.26 refuses as the name of a field or a
 * parameter. The language has more keywords, such as `type` and `default`,
 * which it reads as a name where a name can be. `defer` and `errdefer` are
 * refused in the body of a function only.
 */
export const bloodKeywords: ReadonlySet<string> = new Set([
  'break', 'const', 'continue', 'defer', 'else', 'ensures', 'enum', 'errdefer', 'false', 'fn',
  'for', 'if', 'let', 'loop', 'match', 'move', 'mut', 'namespace', 'priv', 'recur', 'region',
  'requires', 'return', 'self', 'struct', 'test', 'true', 'while'
])

/**
 * The names that a declared type cannot have: three words of the
 * language, and the types and traits of `std` that generated code writes
 * with no path (`Vec<str>`, `@derive(Copy, Eq, Show)`).
 */
export const bloodReservedTypeNames: ReadonlySet<string> = new Set([
  'Copy', 'Eq', 'Map', 'Option', 'Self', 'Show', 'String', 'Substring', 'Vec'
])

/**
 * The namespaces that a project cannot have: the standard library, the
 * package `http`, and the packages that `http` depends on. Blood refuses a
 * namespace with the name of a package that the project uses.
 */
export const bloodPackageNamespaces: ReadonlySet<string> = new Set([
  'html', 'http', 'schedule', 'std', 'tls'
])

/** The files that Blood reads as the description of a package: `package.blood`. */
export const bloodManifestNames: ReadonlySet<string> = new Set(['package', 'workspace'])
