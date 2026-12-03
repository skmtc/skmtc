/**
 * @module @skmtc/lang-swift
 *
 * The Swift target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes Swift. The package has three groups of exports:
 *
 * - The language seam: {@link swift} (the `Lang`), {@link SwiftSnippet},
 *   {@link SwiftFile}, {@link SwiftImport}, {@link SwiftIdentifier},
 *   {@link SwiftDefinition}, the `register` functions and the three
 *   projection bases.
 * - Producers for Swift syntax: {@link SwiftTypeBody},
 *   {@link SwiftInheritance}, {@link SwiftProperty},
 *   {@link SwiftComputedProperty}, {@link SwiftInitializer},
 *   {@link SwiftParameter}, {@link SwiftAssignment},
 *   {@link SwiftEnumCase}, {@link SwiftStringCase}, {@link SwiftOptional},
 *   {@link SwiftArrayType}, {@link SwiftDictionaryType},
 *   {@link SwiftGenericType}, {@link SwiftAccess},
 *   {@link SwiftFunctionValue}, {@link SwiftCall}, {@link SwiftArgument},
 *   {@link SwiftChain}, {@link SwiftExtension}, {@link SwiftMemberSet},
 *   {@link SwiftBlock}, {@link SwiftIndented}, {@link SwiftList},
 *   {@link SwiftStringLiteral}, {@link SwiftComment},
 *   {@link SwiftAttributes} and {@link SwiftDeprecated}. Each is a class
 *   that stores its parts and renders them in `toString()`.
 * - Names: {@link SwiftName}, {@link SwiftNameScope},
 *   {@link SwiftNestedTypes}, {@link SwiftFileTypes} and
 *   {@link toInlineTypeName}.
 *
 * Each module also has a path of its own (`@skmtc/lang-swift/SwiftName`).
 * A generator imports from those paths.
 *
 * Generated code targets Swift 5.9 or later.
 */

/** The language id this package targets. */
export const langId = 'swift' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.swift'] as const

export { swift, MODULE_SCOPE } from '@/src/SwiftLang.ts'
export { SwiftSnippet } from '@/src/SwiftSnippet.ts'
export { SwiftFile, GENERATED_NOTICE, type SwiftFileArgs } from '@/src/SwiftFile.ts'
export { SwiftImport, type SwiftImportArg, type SwiftImportArgs } from '@/src/SwiftImport.ts'
export {
  SwiftIdentifier,
  isSwiftIdentifier,
  type SwiftIdentifierArgs,
  type SwiftIdentifierType
} from '@/src/SwiftIdentifier.ts'
export {
  SwiftDefinition,
  isSwiftDocumented,
  type SwiftDefinitionArgs,
  type SwiftDocumented
} from '@/src/SwiftDefinition.ts'
export {
  createClass,
  createEnum,
  createFunction,
  createProtocol,
  createStruct,
  createTypealias,
  isSwiftEntityType,
  toSwiftEntityType,
  type SwiftEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type SwiftRegisterArgs,
  type SwiftDefineAndRegisterArgs
} from '@/src/register.ts'
export type { SwiftProjectionRegister } from '@/src/SwiftProjectionRegister.ts'
export { toSwiftModelProjectionBase } from '@/src/toSwiftModelProjectionBase.ts'
export type { SwiftModelProjectionInstance, SwiftModelProjectionBaseClass } from '@/src/toSwiftModelProjectionBase.ts'
export { toSwiftOasOperationProjectionBase } from '@/src/toSwiftOasOperationProjectionBase.ts'
export type { SwiftOasOperationProjectionInstance, SwiftOasOperationProjectionBaseClass } from '@/src/toSwiftOasOperationProjectionBase.ts'
export { toSwiftOasOperationIndexBase } from '@/src/toSwiftOasOperationIndexBase.ts'
export type { SwiftOasOperationIndexInstance, SwiftOasOperationIndexBaseClass } from '@/src/toSwiftOasOperationIndexBase.ts'

export { SwiftList, type SwiftListItem, type SwiftListOptions } from '@/src/SwiftList.ts'
export { SwiftIndented } from '@/src/SwiftIndented.ts'
export { SwiftBlock, type SwiftBlockOptions } from '@/src/SwiftBlock.ts'
export { SwiftComment, SwiftCommentLine } from '@/src/SwiftComment.ts'
export {
  SwiftAttributes,
  SwiftDeprecated,
  isSwiftAttributed,
  type SwiftAttributed
} from '@/src/SwiftAttributes.ts'
export { SwiftAccess, type SwiftAccessArgs } from '@/src/SwiftAccess.ts'
export { SwiftOptional, type SwiftOptionalArgs } from '@/src/SwiftOptional.ts'
export { SwiftInheritance } from '@/src/SwiftInheritance.ts'
export { SwiftTypeBody, type SwiftTypeBodyArgs } from '@/src/SwiftTypeBody.ts'
export { SwiftProperty, type SwiftPropertyArgs } from '@/src/SwiftProperty.ts'
export {
  SwiftComputedProperty,
  type SwiftComputedPropertyArgs
} from '@/src/SwiftComputedProperty.ts'
export { SwiftInitializer, type SwiftInitializerArgs } from '@/src/SwiftInitializer.ts'
export { SwiftParameter, type SwiftParameterArgs } from '@/src/SwiftParameter.ts'
export { SwiftAssignment } from '@/src/SwiftAssignment.ts'
export { SwiftArrayType } from '@/src/SwiftArrayType.ts'
export { SwiftDictionaryType } from '@/src/SwiftDictionaryType.ts'
export { SwiftGenericType, type SwiftGenericTypeArgs } from '@/src/SwiftGenericType.ts'
export { SwiftExtension, type SwiftExtensionArgs } from '@/src/SwiftExtension.ts'
export { SwiftStringLiteral } from '@/src/SwiftStringLiteral.ts'
export { SwiftEnumCase, type SwiftEnumCaseArgs } from '@/src/SwiftEnumCase.ts'
export { SwiftStringCase, type SwiftStringCaseArgs } from '@/src/SwiftStringCase.ts'
export {
  SwiftFunctionValue,
  SwiftEffects,
  SwiftResult,
  type SwiftFunctionValueArgs,
  type SwiftEffectsArgs
} from '@/src/SwiftFunctionValue.ts'
export {
  SwiftCall,
  SwiftArgument,
  SwiftChain,
  SwiftChainedCall,
  type SwiftCallArgs,
  type SwiftArgumentArgs,
  type SwiftChainArgs
} from '@/src/SwiftCall.ts'
export { SwiftMemberSet } from '@/src/SwiftMemberSet.ts'

export { SwiftName } from '@/src/SwiftName.ts'
export { SwiftNameScope } from '@/src/SwiftNameScope.ts'
export { toInlineTypeName, type SwiftInlineWords } from '@/src/toInlineTypeName.ts'
export {
  SwiftNestedTypes,
  SwiftFileTypes,
  SwiftOwnType,
  type SwiftOwnTypeArgs,
  type SwiftTypeScope,
  type SwiftDeclareArgs,
  type SwiftNestedTypesArgs,
  type SwiftFileTypesArgs
} from '@/src/SwiftTypeScope.ts'
export {
  swiftKeywords,
  swiftReservedMembers,
  swiftReservedTypes,
  swiftStandardTypes
} from '@/src/keywords.ts'
