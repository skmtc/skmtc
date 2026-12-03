/**
 * @module @skmtc/lang-php
 *
 * The PHP target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes PHP. The package has three groups of exports:
 *
 * - The language seam: {@link php} (the `Lang`), {@link PhpSnippet},
 *   {@link PhpFile}, {@link PhpImport}, {@link PhpIdentifier},
 *   {@link PhpDefinition}, the `register` functions, the model projection
 *   base, the operation projection base and the Index base.
 * - Producers for PHP syntax: {@link PhpClassValue}, {@link PhpConstructor},
 *   {@link PhpMethod}, {@link PhpFunctionValue}, {@link PhpMethodSet},
 *   {@link PhpPathFormat}, {@link PhpParameter}, {@link PhpEnumValue},
 *   {@link PhpEnumCase}, {@link PhpArray}, {@link PhpArrayEntry},
 *   {@link PhpSpread}, {@link PhpCall}, {@link PhpNamedArgument},
 *   {@link PhpBlock}, {@link PhpIndented}, {@link PhpList},
 *   {@link PhpNullable}, {@link PhpReturn}, {@link PhpVariable},
 *   {@link PhpDocBlock}, {@link PhpDocTag}, {@link PhpDocParam},
 *   {@link PhpDocList} and {@link PhpDocMap}; the calls {@link PhpNew},
 *   {@link PhpStaticCall} and {@link PhpMethodCall}; and the expressions
 *   {@link PhpPropertyAccess}, {@link PhpArrayAccess}, {@link PhpString},
 *   {@link PhpOrNull}, {@link PhpWhenSet}, {@link PhpIsNotNull},
 *   {@link PhpArrowFunction}, {@link PhpObjectCast}, {@link PhpMatch},
 *   {@link PhpMatchArm} and {@link PhpThrow}. Each is a class that stores its parts and
 *   renders them in `toString()`.
 * - Names and literals: {@link PhpName}, {@link PhpClassName},
 *   {@link PhpNameScope}, {@link PhpVariableNames}, {@link PhpCaseNames},
 *   {@link findInlineType}, {@link toGeneratedPath},
 *   {@link toNamespace}.
 *
 * Each module has an export path of its own (`@skmtc/lang-php/PhpList`).
 * Import a module by that path, and not from this file.
 *
 * Generated code targets PHP 8.2 or later.
 */

/** The language id this package targets. */
export const langId = 'php' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.php'] as const

export { php } from '@/src/PhpLang.ts'
export { PhpSnippet } from '@/src/PhpSnippet.ts'
export { GENERATED_NOTICE, PhpFile, type PhpFileArgs } from '@/src/PhpFile.ts'
export { PhpClassName, type PhpClassNameArgs } from '@/src/PhpClassName.ts'
export {
  PhpImport,
  type PhpImportArg,
  type PhpImportArgs,
  PhpUse,
  type PhpUseArgs,
} from '@/src/PhpImport.ts'
export {
  isPhpIdentifier,
  PhpIdentifier,
  type PhpIdentifierArgs,
  type PhpIdentifierType,
} from '@/src/PhpIdentifier.ts'
export {
  isPhpDocumented,
  PhpDefinition,
  type PhpDefinitionArgs,
  type PhpDocumented,
} from '@/src/PhpDefinition.ts'
export {
  createClass,
  type CreateClassOptions,
  createEnum,
  createInterface,
  createMethod,
  type CreateMethodOptions,
  createTrait,
  FINAL_READONLY,
  finalReadonlyClass,
  isPhpEntityType,
  type PhpEntityType,
  toPhpEntityType,
} from '@/src/createIdentifier.ts'
export {
  defineAndRegister,
  type PhpDefineAndRegisterArgs,
  type PhpRegisterArgs,
  register,
} from '@/src/register.ts'
export type { PhpProjectionRegister } from '@/src/PhpProjectionRegister.ts'
export { toPhpModelProjectionBase } from '@/src/toPhpModelProjectionBase.ts'
export type { PhpModelProjectionInstance, PhpModelProjectionBaseClass } from '@/src/toPhpModelProjectionBase.ts'
export { toPhpOasOperationProjectionBase } from '@/src/toPhpOasOperationProjectionBase.ts'
export type { PhpOasOperationProjectionInstance, PhpOasOperationProjectionBaseClass } from '@/src/toPhpOasOperationProjectionBase.ts'
export { toPhpOasOperationIndexBase } from '@/src/toPhpOasOperationIndexBase.ts'
export type { PhpOasOperationIndexInstance, PhpOasOperationIndexBaseClass } from '@/src/toPhpOasOperationIndexBase.ts'

export { PhpList, type PhpListItem, type PhpListOptions } from '@/src/PhpList.ts'
export { PhpIndented } from '@/src/PhpIndented.ts'
export { PhpBlock, type PhpBlockOptions } from '@/src/PhpBlock.ts'
export {
  PhpDocBlock,
  type PhpDocBlockArgs,
  PhpDocLines,
  PhpDocParam,
  type PhpDocParamArgs,
  PhpDocTag,
  type PhpDocTagArgs,
  PhpDocText,
} from '@/src/PhpDocBlock.ts'
export { PhpDocList, PhpDocMap } from '@/src/PhpDocType.ts'
export { PhpString } from '@/src/PhpString.ts'
export {
  PhpArrayAccess,
  type PhpArrayAccessArgs,
  PhpPropertyAccess,
  type PhpPropertyAccessArgs,
} from '@/src/PhpAccess.ts'
export {
  PhpArrowFunction,
  type PhpArrowFunctionArgs,
  PhpIsNotNull,
  PhpMatch,
  type PhpMatchArgs,
  PhpMatchArm,
  type PhpMatchArmArgs,
  PhpObjectCast,
  PhpOrNull,
  PhpThrow,
  PhpWhenSet,
  type PhpWhenSetArgs,
} from '@/src/PhpExpression.ts'
export { PhpNullable, type PhpNullableArgs } from '@/src/PhpNullable.ts'
export { PhpReturn } from '@/src/PhpReturn.ts'
export { PhpVariable } from '@/src/PhpVariable.ts'
export {
  PhpConstructor,
  type PhpConstructorArgs,
  PhpMethod,
  type PhpMethodArgs,
  PhpParameter,
  type PhpParameterArgs,
} from '@/src/PhpMethod.ts'
export { PhpFunctionValue, type PhpFunctionValueArgs } from '@/src/PhpFunctionValue.ts'
export { PhpMethodSet, type PhpMethodSetArgs } from '@/src/PhpMethodSet.ts'
export { PhpPathFormat, PhpPathLiteral } from '@/src/PhpPathFormat.ts'
export { PhpClassValue, type PhpClassValueArgs } from '@/src/PhpClassValue.ts'
export {
  PhpEnumCase,
  type PhpEnumCaseArgs,
  PhpEnumValue,
  type PhpEnumValueArgs,
} from '@/src/PhpEnumValue.ts'
export { PhpArray, PhpArrayEntry, type PhpArrayEntryArgs, PhpSpread } from '@/src/PhpArray.ts'
export {
  PhpArguments,
  type PhpArgumentsOptions,
  PhpCall,
  type PhpCallArgs,
  PhpMethodCall,
  type PhpMethodCallArgs,
  PhpNamedArgument,
  type PhpNamedArgumentArgs,
  PhpNew,
  type PhpNewArgs,
  PhpStaticCall,
  type PhpStaticCallArgs,
} from '@/src/PhpCall.ts'

export { PhpName } from '@/src/PhpName.ts'
export { PhpCaseNames, PhpNameScope, PhpVariableNames } from '@/src/PhpNameScope.ts'
export { toGeneratedPath } from '@/src/toGeneratedPath.ts'
export { findInlineType, type FindInlineTypeArgs } from '@/src/findInlineType.ts'
export { toNamespace } from '@/src/toNamespace.ts'
export { phpKeywords, phpReservedTypeNames } from '@/src/keywords.ts'
