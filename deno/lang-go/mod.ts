/**
 * @module @skmtc/lang-go
 *
 * The Go target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection bases from
 * this package writes Go. The package has three groups of exports:
 *
 * - The language seam: {@link go} (the `Lang`), {@link GoSnippet},
 *   {@link GoFile}, {@link GoImport}, {@link GoIdentifier},
 *   {@link GoDefinition}, the `register` functions and the three
 *   projection bases.
 * - Producers for Go syntax: {@link GoStruct}, {@link GoField},
 *   {@link GoTag}, {@link GoOmitTag}, {@link GoFunctionValue}, {@link GoParameter},
 *   {@link GoBlock}, {@link GoIf}, {@link GoIndented}, {@link GoList},
 *   {@link GoPointer}, {@link GoConstBlock}, {@link GoMethodSet},
 *   {@link GoPathFormat} and {@link GoComment}. Each is a class that stores its parts and renders
 *   them in `toString()`.
 * - Names and literals: {@link GoName}, {@link GoNameScope},
 *   {@link toInlineTypeName}, {@link findInlineType},
 *   {@link toStringLiteral}, {@link isJsonTagName},
 *   {@link toPackageName}.
 *
 * Generated code targets Go 1.24 or later.
 */

/** The language id this package targets. */
export const langId = 'go' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.go'] as const

export { go } from '@/src/GoLang.ts'
export { GoSnippet } from '@/src/GoSnippet.ts'
export { GoFile, GENERATED_NOTICE, type GoFileArgs } from '@/src/GoFile.ts'
export {
  GoImport,
  type GoImportArg,
  type GoImportArgs,
  type GoImportGroup
} from '@/src/GoImport.ts'
export {
  GoIdentifier,
  isGoIdentifier,
  RECEIVER,
  type GoIdentifierArgs,
  type GoIdentifierType
} from '@/src/GoIdentifier.ts'
export {
  GoDefinition,
  isGoDocumented,
  type GoDefinitionArgs,
  type GoDocumented
} from '@/src/GoDefinition.ts'
export {
  createAlias,
  createFunction,
  createMethod,
  createType,
  isGoEntityType,
  toGoEntityType,
  type CreateMethodArgs,
  type GoEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type GoRegisterArgs,
  type GoDefineAndRegisterArgs
} from '@/src/register.ts'
export type { GoProjectionRegister } from '@/src/GoProjectionRegister.ts'
export { toGoModelProjectionBase } from '@/src/toGoModelProjectionBase.ts'
export type { GoModelProjectionInstance, GoModelProjectionBaseClass } from '@/src/toGoModelProjectionBase.ts'
export { toGoOasOperationProjectionBase } from '@/src/toGoOasOperationProjectionBase.ts'
export type { GoOasOperationProjectionInstance, GoOasOperationProjectionBaseClass } from '@/src/toGoOasOperationProjectionBase.ts'
export { toGoOasOperationIndexBase } from '@/src/toGoOasOperationIndexBase.ts'
export type { GoOasOperationIndexInstance, GoOasOperationIndexBaseClass } from '@/src/toGoOasOperationIndexBase.ts'

export { GoList, type GoListItem, type GoListOptions } from '@/src/GoList.ts'
export { GoIndented } from '@/src/GoIndented.ts'
export { GoBlock, type GoBlockOptions } from '@/src/GoBlock.ts'
export { GoIf, type GoIfArgs } from '@/src/GoIf.ts'
export { GoComment } from '@/src/GoComment.ts'
export { GoPointer, type GoPointerArgs } from '@/src/GoPointer.ts'
export {
  GoStruct,
  GoField,
  GoTag,
  GoOmitTag,
  GoTags,
  isJsonTagName,
  type GoFieldArgs,
  type GoTagArgs
} from '@/src/GoStruct.ts'
export {
  GoFunctionValue,
  GoParameter,
  GoResults,
  type GoFunctionValueArgs,
  type GoParameterArgs
} from '@/src/GoFunctionValue.ts'
export {
  GoConstBlock,
  GoConstant,
  type GoConstBlockArgs,
  type GoConstantArgs
} from '@/src/GoConstBlock.ts'
export { GoMethodSet, type GoMethodSetArgs } from '@/src/GoMethodSet.ts'
export { GoPathFormat } from '@/src/GoPathFormat.ts'

export { GoName } from '@/src/GoName.ts'
export { GoNameScope } from '@/src/GoNameScope.ts'
export { toInlineTypeName } from '@/src/toInlineTypeName.ts'
export { findInlineType, type FindInlineTypeArgs } from '@/src/findInlineType.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { DEFAULT_PACKAGE, toPackageFolder, toPackageName } from '@/src/toPackageName.ts'
export { goBuildTargets, goInitialisms, goKeywords, goPredeclared } from '@/src/keywords.ts'
