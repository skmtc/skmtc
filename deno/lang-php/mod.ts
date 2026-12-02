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
 *   {@link PhpNullable}, {@link PhpReturn}, {@link PhpVariable}, {@link PhpDocBlock} and {@link PhpDocTag}. Each is
 *   a class that stores its parts and renders them in `toString()`.
 * - Names and literals: {@link PhpName}, {@link PhpNameScope},
 *   {@link toInlineTypeName}, {@link findInlineType},
 *   {@link toStringLiteral}, {@link toNamespace}.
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
export { PhpFile, GENERATED_NOTICE, type PhpFileArgs } from '@/src/PhpFile.ts'
export {
  PhpImport,
  PhpUse,
  type PhpImportArg,
  type PhpImportArgs,
  type PhpUseArgs
} from '@/src/PhpImport.ts'
export {
  PhpIdentifier,
  isPhpIdentifier,
  type PhpIdentifierArgs,
  type PhpIdentifierType
} from '@/src/PhpIdentifier.ts'
export {
  PhpDefinition,
  isPhpDocumented,
  type PhpDefinitionArgs,
  type PhpDocumented
} from '@/src/PhpDefinition.ts'
export {
  createClass,
  createEnum,
  createInterface,
  createMethod,
  createTrait,
  isPhpEntityType,
  toPhpEntityType,
  type CreateClassOptions,
  type CreateMethodOptions,
  type PhpEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type PhpRegisterArgs,
  type PhpDefineAndRegisterArgs
} from '@/src/register.ts'
export { toPhpModelProjectionBase } from '@/src/toPhpModelProjectionBase.ts'
export { toPhpOasOperationProjectionBase } from '@/src/toPhpOasOperationProjectionBase.ts'
export { toPhpOasOperationIndexBase } from '@/src/toPhpOasOperationIndexBase.ts'

export { PhpList, type PhpListItem, type PhpListOptions } from '@/src/PhpList.ts'
export { PhpIndented } from '@/src/PhpIndented.ts'
export { PhpBlock, type PhpBlockOptions } from '@/src/PhpBlock.ts'
export {
  PhpDocBlock,
  PhpDocTag,
  type PhpDocBlockArgs,
  type PhpDocTagArgs
} from '@/src/PhpDocBlock.ts'
export { PhpNullable, type PhpNullableArgs } from '@/src/PhpNullable.ts'
export { PhpReturn } from '@/src/PhpReturn.ts'
export { PhpVariable } from '@/src/PhpVariable.ts'
export {
  PhpConstructor,
  PhpMethod,
  PhpParameter,
  type PhpConstructorArgs,
  type PhpMethodArgs,
  type PhpParameterArgs
} from '@/src/PhpMethod.ts'
export { PhpFunctionValue, type PhpFunctionValueArgs } from '@/src/PhpFunctionValue.ts'
export { PhpMethodSet, type PhpMethodSetArgs } from '@/src/PhpMethodSet.ts'
export { PhpPathFormat } from '@/src/PhpPathFormat.ts'
export { PhpClassValue, type PhpClassValueArgs } from '@/src/PhpClassValue.ts'
export {
  PhpEnumCase,
  PhpEnumValue,
  type PhpEnumCaseArgs,
  type PhpEnumValueArgs
} from '@/src/PhpEnumValue.ts'
export { PhpArray, PhpArrayEntry, PhpSpread, type PhpArrayEntryArgs } from '@/src/PhpArray.ts'
export {
  PhpCall,
  PhpNamedArgument,
  type PhpCallArgs,
  type PhpNamedArgumentArgs
} from '@/src/PhpCall.ts'

export { PhpName } from '@/src/PhpName.ts'
export { PhpNameScope } from '@/src/PhpNameScope.ts'
export { toInlineTypeName } from '@/src/toInlineTypeName.ts'
export { findInlineType, type FindInlineTypeArgs } from '@/src/findInlineType.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { toNamespace } from '@/src/toNamespace.ts'
export { phpKeywords, phpReservedTypeNames } from '@/src/keywords.ts'
