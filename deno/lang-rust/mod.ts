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
 *   {@link RsFunctionValue}, {@link RsParameter},
 *   {@link RsChain}, {@link RsAwait}, {@link RsReceiver}, {@link RsOption},
 *   {@link RsVec}, {@link RsBox}, {@link RsUnit}, {@link RsDerive},
 *   {@link RsTraitImpl}, {@link RsBlock}, {@link RsIndented}, {@link RsList},
 *   {@link RsUse} and {@link RsDocComment}. Each is a class that stores its parts and
 *   renders them in `toString()`.
 * - Names and literals: {@link RsName}, {@link RsNameScope},
 *   {@link toInlineTypeName}, {@link defineInlineType},
 *   {@link toModuleName}, {@link RsStringLiteral}.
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
export { RsFile, type RsFileArgs } from '@/src/RsFile.ts'
export {
  RsFileDefinitions,
  RsFileSection,
  RsGeneratedNotice,
  RsModuleDeclarations,
  RsReExports,
  RsUseGroup,
  type RsUseGroupArgs
} from '@/src/RsFileSections.ts'
export { RsModulePath, type RsModulePathArgs } from '@/src/RsModulePath.ts'
export { RsImport, type RsImportArgs, type RsImportGroup } from '@/src/RsImport.ts'
export {
  RsModule,
  RsModuleDeclaration,
  RsReExport,
  type RsModuleArgs,
  type RsModuleDeclarationArgs,
  type RsReExportArgs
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
  isRsImplemented,
  type RsAttributed,
  type RsDefinitionArgs,
  type RsDocumented,
  type RsImplemented
} from '@/src/RsDefinition.ts'
export {
  createAlias,
  createAsyncFunction,
  createConst,
  createEnum,
  createFunction,
  createImpl,
  createStruct,
  isRsEntityType,
  toRsEntityType,
  type CreateConstArgs,
  type CreateImplArgs,
  type RsEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  registerModule,
  defineAndRegister,
  toRsFile,
  type RsRegisterArgs,
  type RsDefineAndRegisterArgs
} from '@/src/register.ts'
export type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'
export { toRsModelProjectionBase } from '@/src/toRsModelProjectionBase.ts'
export type { RsModelProjectionInstance, RsModelProjectionBaseClass } from '@/src/toRsModelProjectionBase.ts'
export { toRsOasOperationProjectionBase } from '@/src/toRsOasOperationProjectionBase.ts'
export type { RsOasOperationProjectionInstance, RsOasOperationProjectionBaseClass } from '@/src/toRsOasOperationProjectionBase.ts'
export { toRsOasOperationIndexBase } from '@/src/toRsOasOperationIndexBase.ts'
export type { RsOasOperationIndexInstance, RsOasOperationIndexBaseClass } from '@/src/toRsOasOperationIndexBase.ts'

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
export { RsBox, RsOption, RsUnit, RsVec, type RsOptionArgs } from '@/src/RsType.ts'
export { RsDerive } from '@/src/RsDerive.ts'
export {
  RsGenericParameters,
  RsImplementations,
  RsTraitImpl,
  type RsImplementationsArgs,
  type RsTraitImplArgs
} from '@/src/RsTraitImpl.ts'
export {
  RsFunctionValue,
  RsParameter,
  RsReceiver,
  RsResult,
  type RsFunctionValueArgs,
  type RsParameterArgs
} from '@/src/RsFunction.ts'
export { RsAwait, RsChain, type RsChainArgs } from '@/src/RsChain.ts'

export { RsName } from '@/src/RsName.ts'
export { RsNameScope } from '@/src/RsNameScope.ts'
export { toInlineTypeName } from '@/src/toInlineTypeName.ts'
export { defineInlineType, type DefineInlineTypeArgs } from '@/src/defineInlineType.ts'
export {
  MODULE_FILE,
  isModuleFile,
  isRootModuleFile,
  toModuleFilePath,
  toModuleName
} from '@/src/toModuleName.ts'
export { RsStringLiteral } from '@/src/RsStringLiteral.ts'
export { rustKeywords, rustReservedTypeNames, rustStandardCrates } from '@/src/keywords.ts'
