/**
 * ECMAScript's IdentifierName: `ID_Start`, `$` or `_` first, then
 * `ID_Continue`, `$`, ZWNJ or ZWJ.
 *
 * https://tc39.es/ecma262/#prod-IdentifierName
 */
const identifierName = /^[\p{ID_Start}$_][\p{ID_Continue}$\u{200C}\u{200D}]*$/u

/** Whether `name` can name a property without quotes. A reserved word can. */
export const isIdentifierName = (name: string): boolean => identifierName.test(name)
