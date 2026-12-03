/**
 * @module @skmtc/lang-python
 *
 * The Python target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection bases from
 * this package writes Python. The package has three groups of exports:
 *
 * - The language seam: {@link python} (the `Lang`), {@link PySnippet},
 *   {@link PyFile}, {@link PyImport}, {@link PyIdentifier},
 *   {@link PyDefinition}, the `register` functions and the three
 *   projection bases.
 * - Producers for Python syntax: {@link PyClassValue},
 *   {@link PyFunctionValue}, {@link PyParameters}, {@link PyBody},
 *   {@link PyIndented}, {@link PyList}, {@link PyCall}, {@link PyDict},
 *   {@link PySubscript} and {@link PyDocstring}. Each is a class that
 *   stores its parts and renders them in `toString()`.
 * - Names and literals: {@link snakeCase}, {@link sanitizeIdentifier},
 *   {@link toStringLiteral}, {@link toModuleName}.
 *
 * Generated code targets Python 3.12 or later.
 */

/** The language id this package targets. */
export const langId = 'python' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.py'] as const

export { python } from '@/src/PyLang.ts'
export { PySnippet } from '@/src/PySnippet.ts'
export { PyFile, type PyFileArgs } from '@/src/PyFile.ts'
export {
  PyImport,
  type PyImportGroup,
  type PyImportNameArg,
  type PyImportOptions,
  type PyImportSpecifier
} from '@/src/PyImport.ts'
export {
  PyIdentifier,
  isPyIdentifier,
  type PyIdentifierArgs,
  type PyIdentifierType
} from '@/src/PyIdentifier.ts'
export { PyDefinition, type PyDefinitionArgs } from '@/src/PyDefinition.ts'
export { PyDecorators, isPyDecorated, type PyDecorated } from '@/src/PyDecorators.ts'
export {
  createClass,
  createFunction,
  createTypeAlias,
  createVariable,
  isPyEntityType,
  toPyEntityType,
  type CreateFunctionArgs,
  type CreateVariableArgs,
  type PyEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type PyRegisterArgs,
  type PyDefineAndRegisterArgs
} from '@/src/register.ts'
export type { PyProjectionRegister } from '@/src/PyProjectionRegister.ts'
export { toPyModelProjectionBase } from '@/src/toPyModelProjectionBase.ts'
export type { PyModelProjectionInstance, PyModelProjectionBaseClass } from '@/src/toPyModelProjectionBase.ts'
export { toPyOasOperationProjectionBase } from '@/src/toPyOasOperationProjectionBase.ts'
export type { PyOasOperationProjectionInstance, PyOasOperationProjectionBaseClass } from '@/src/toPyOasOperationProjectionBase.ts'
export { toPyOasOperationIndexBase } from '@/src/toPyOasOperationIndexBase.ts'
export type { PyOasOperationIndexInstance, PyOasOperationIndexBaseClass } from '@/src/toPyOasOperationIndexBase.ts'

export { PyList, type PyListItem, type PyListOptions } from '@/src/PyList.ts'
export { PyIndented } from '@/src/PyIndented.ts'
export { PyBody, type PyBodyOptions } from '@/src/PyBody.ts'
export { PyDocstring } from '@/src/PyDocstring.ts'
export { PyClassValue, type PyClassValueArgs } from '@/src/PyClassValue.ts'
export { PyFunctionValue, type PyFunctionValueArgs } from '@/src/PyFunctionValue.ts'
export { PyParameter, type PyParameterArgs } from '@/src/PyParameter.ts'
export { PyParameters, type PyParametersArgs } from '@/src/PyParameters.ts'
export {
  PyCall,
  PyKeywordArgument,
  type PyCallArgs,
  type PyKeywordArgumentArgs
} from '@/src/PyCall.ts'
export { PyDict, PyDictEntry, type PyDictEntryArgs } from '@/src/PyDict.ts'
export { PySubscript, type PySubscriptArgs } from '@/src/PySubscript.ts'

export { snakeCase } from '@/src/snakeCase.ts'
export { PyNameScope } from '@/src/PyNameScope.ts'
export { toInlineClassName } from '@/src/toInlineClassName.ts'
export { findInlineClass, type FindInlineClassArgs } from '@/src/findInlineClass.ts'
export { sanitizeIdentifier } from '@/src/sanitizeIdentifier.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { toModuleName, type ToModuleNameArgs } from '@/src/toModuleName.ts'
export { pyKeywords, isPyIdentifierName } from '@/src/keywords.ts'
