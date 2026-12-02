/**
 * @module @skmtc/lang-rust
 *
 * The Rust target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes Rust. The package has three groups of exports:
 *
 * - The language seam: {@link rust} (the `Lang`), {@link RsSnippet},
 *   {@link RsFile}, {@link RsImport}, {@link RsModule},
 *   {@link RsIdentifier}, {@link RsDefinition}, the `register` functions
 *   and the projection bases for a model, an operation and an Index.
 * - Producers for Rust syntax: {@link RsStruct}, {@link RsField},
 *   {@link RsEnum}, {@link RsUnitVariant}, {@link RsTupleVariant},
 *   {@link RsAttribute}, {@link RsNameValue}, {@link RsGeneric},
 *   {@link RsFunctionValue}, {@link RsParameter}, {@link RsImpl},
 *   {@link RsChain}, {@link RsBlock}, {@link RsIndented}, {@link RsList},
 *   {@link RsUse} and {@link RsDocComment}. Each is a class that stores its parts and
 *   renders them in `toString()`.
 * - Names and literals: {@link RsName}, {@link RsNameScope},
 *   {@link toInlineTypeName}, {@link findInlineType},
 *   {@link toModuleName}, {@link toStringLiteral}.
 *
 * Each module has an export path of its own (`@skmtc/lang-rust/RsStruct`).
 * A generator imports from those paths, and not from this file.
 *
 * Generated code targets the 2021 edition of Rust or later.
 */

/** The language id this package targets. */
export const langId = 'rust' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.rs'] as const

export { rust } from '@/src/RsLang.ts'
export { RsSnippet } from '@/src/RsSnippet.ts'
export { RsFile, GENERATED_NOTICE, type RsFileArgs } from '@/src/RsFile.ts'
export { RsImport, type RsImportArgs, type RsImportGroup } from '@/src/RsImport.ts'
export {
  RsModule,
  RsModuleDeclaration,
  type RsModuleArgs,
  type RsModuleDeclarationArgs
} from '@/src/RsModule.ts'
export { RsUse, RsUseNames, type RsUseArgs } from '@/src/RsUse.ts'
export {
  RsIdentifier,
  isRsIdentifier,
  type RsIdentifierArgs,
  type RsIdentifierType
} from '@/src/RsIdentifier.ts'
export {
  RsDefinition,
  RsTerminator,
  isRsAttributed,
  isRsDocumented,
  type RsAttributed,
  type RsDefinitionArgs,
  type RsDocumented
} from '@/src/RsDefinition.ts'
export {
  createAlias,
  createAsyncFunction,
  createConst,
  createEnum,
  createFunction,
  createStruct,
  isRsEntityType,
  toRsEntityType,
  type CreateConstArgs,
  type RsEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type RsRegisterArgs,
  type RsDefineAndRegisterArgs
} from '@/src/register.ts'
export { toRsModelProjectionBase } from '@/src/toRsModelProjectionBase.ts'
export { toRsOasOperationProjectionBase } from '@/src/toRsOasOperationProjectionBase.ts'
export { toRsOasOperationIndexBase } from '@/src/toRsOasOperationIndexBase.ts'

export { RsList, type RsListItem, type RsListOptions } from '@/src/RsList.ts'
export { RsIndented } from '@/src/RsIndented.ts'
export { RsBlock, type RsBlockOptions } from '@/src/RsBlock.ts'
export { RsDocComment, RsDocLine } from '@/src/RsDocComment.ts'
export {
  RsAttribute,
  RsAttributes,
  RsNameValue,
  type RsAttributeArgs,
  type RsNameValueArgs
} from '@/src/RsAttribute.ts'
export { RsStruct, RsField, type RsFieldArgs } from '@/src/RsStruct.ts'
export {
  RsEnum,
  RsTupleVariant,
  RsUnitVariant,
  type RsTupleVariantArgs,
  type RsUnitVariantArgs
} from '@/src/RsEnum.ts'
export { RsGeneric, type RsGenericArgs } from '@/src/RsGeneric.ts'
export {
  RsFunctionValue,
  RsParameter,
  RsResult,
  type RsFunctionValueArgs,
  type RsParameterArgs
} from '@/src/RsFunction.ts'
export { RsImpl, type RsImplArgs } from '@/src/RsImpl.ts'
export { RsChain, type RsChainArgs } from '@/src/RsChain.ts'

export { RsName } from '@/src/RsName.ts'
export { RsNameScope } from '@/src/RsNameScope.ts'
export { toInlineTypeName } from '@/src/toInlineTypeName.ts'
export { findInlineType, type FindInlineTypeArgs } from '@/src/findInlineType.ts'
export { MODULE_FILE, toModuleFilePath, toModuleName } from '@/src/toModuleName.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { rustKeywords, rustPathKeywords, rustStandardCrates } from '@/src/keywords.ts'
