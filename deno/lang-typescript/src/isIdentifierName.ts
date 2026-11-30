/**
 * Whether `name` can name a property without quotes. A reserved word can.
 *
 * This is ECMAScript's IdentifierName. The Unicode tables are Babel's, so the
 * answer does not depend on the Unicode version of the runtime.
 *
 * https://tc39.es/ecma262/#prod-IdentifierName
 */
export { isIdentifierName } from '@/vendor/babel-helper-validator-identifier/identifier.ts'
