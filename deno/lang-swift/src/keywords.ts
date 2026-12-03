/**
 * The reserved words of Swift. A member can have one of these names when
 * the name is written in backticks: `` var `class`: String ``.
 */
export const swiftKeywords: ReadonlySet<string> = new Set([
  'Any',
  'Self',
  '_',
  'as',
  'associatedtype',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'continue',
  'default',
  'defer',
  'deinit',
  'do',
  'else',
  'enum',
  'extension',
  'fallthrough',
  'false',
  'fileprivate',
  'for',
  'func',
  'guard',
  'if',
  'import',
  'in',
  'init',
  'inout',
  'internal',
  'is',
  'let',
  'nil',
  'operator',
  'precedencegroup',
  'private',
  'protocol',
  'public',
  'repeat',
  'rethrows',
  'return',
  'self',
  'static',
  'struct',
  'subscript',
  'super',
  'switch',
  'throw',
  'throws',
  'true',
  'try',
  'typealias',
  'var',
  'where',
  'while'
])

/**
 * The names that a member cannot have, in backticks or not:
 *
 * - `self`: a parameter of that name hides the instance in an initializer;
 * - `hashValue`: a property of that name is read as the hash of a
 *   `Hashable` type.
 */
export const swiftReservedMembers: ReadonlySet<string> = new Set(['self', 'hashValue'])

/**
 * The names that a type cannot have. `Type` and `Protocol` are the two
 * members that every type has (`Pet.Type`), and `Any` and `Self` are types
 * of the language.
 */
export const swiftReservedTypes: ReadonlySet<string> = new Set(['Any', 'Self', 'Type', 'Protocol'])

/**
 * The types of the standard library and of Foundation that generated code
 * and the code beside it name most. A model with one of these names hides
 * the type in the whole module, so a generator gives the model another
 * name.
 */
export const swiftStandardTypes: ReadonlySet<string> = new Set([
  'Array',
  'Bool',
  'CaseIterable',
  'Character',
  'Codable',
  'CodingKey',
  'Data',
  'Date',
  'Decodable',
  'Decoder',
  'DecodingError',
  'Dictionary',
  'Double',
  'Encodable',
  'Encoder',
  'EncodingError',
  'Equatable',
  'Error',
  'Float',
  'Hashable',
  'Identifiable',
  'Int',
  'Int32',
  'Int64',
  'Never',
  'Optional',
  'Result',
  'Sendable',
  'Set',
  'String',
  'Task',
  'URL',
  'UUID',
  'Void'
])
