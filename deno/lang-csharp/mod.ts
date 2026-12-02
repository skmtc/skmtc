/**
 * @module @skmtc/lang-csharp
 *
 * The C# target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes C#. The package has three groups of exports:
 *
 * - The language seam: {@link csharp} (the `Lang`), {@link CsSnippet},
 *   {@link CsFile}, {@link CsImport}, {@link CsIdentifier},
 *   {@link CsDefinition}, the `register` functions and the projection
 *   bases.
 * - Producers for C# syntax: {@link CsRecord}, {@link CsProperty},
 *   {@link CsEnum}, {@link CsEnumMember}, {@link CsAttribute},
 *   {@link CsHeritage}, {@link CsAliasTarget}, {@link CsGeneric},
 *   {@link CsNullable}, {@link CsQualifiedName}, {@link CsParameter},
 *   {@link CsMethodValue}, {@link CsMethodHead}, {@link CsClassValue},
 *   {@link CsCallChain}, {@link CsBlock}, {@link CsIndented},
 *   {@link CsList} and {@link CsDocComment}. Each is
 *   a class that stores its parts and renders them in `toString()`.
 * - Names and literals: {@link CsName}, {@link CsNameScope},
 *   {@link toInlineTypeName}, {@link findInlineType},
 *   {@link toStringLiteral}, {@link toNamespaceName}.
 *
 * Each module has an export path of its own
 * (`@skmtc/lang-csharp/CsSnippet`). A generator imports from those paths.
 *
 * Generated code targets C# 12 or later.
 */

/** The language id this package targets. */
export const langId = 'csharp' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.cs'] as const

export { csharp } from '@/src/CsLang.ts'
export { CsSnippet } from '@/src/CsSnippet.ts'
export { CsFile, GENERATED_NOTICE, type CsFileArgs } from '@/src/CsFile.ts'
export { CsImport, type CsImportArgs } from '@/src/CsImport.ts'
export {
  CsIdentifier,
  isCsIdentifier,
  type CsIdentifierArgs,
  type CsIdentifierType
} from '@/src/CsIdentifier.ts'
export {
  CsDefinition,
  isCsAttributed,
  isCsDocumented,
  isCsTyped,
  type CsAttributed,
  type CsDefinitionArgs,
  type CsDocumented,
  type CsTyped
} from '@/src/CsDefinition.ts'
export {
  createAlias,
  createClass,
  createEnum,
  createInterface,
  createMethod,
  createRecord,
  isCsEntityType,
  toCsEntityType,
  type CsEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type CsRegisterArgs,
  type CsDefineAndRegisterArgs
} from '@/src/register.ts'
export { toCsModelProjectionBase } from '@/src/toCsModelProjectionBase.ts'
export { toCsOasOperationProjectionBase } from '@/src/toCsOasOperationProjectionBase.ts'
export { toCsOasOperationIndexBase } from '@/src/toCsOasOperationIndexBase.ts'

export { CsList, type CsListItem, type CsListOptions } from '@/src/CsList.ts'
export { CsIndented } from '@/src/CsIndented.ts'
export { CsBlock, type CsBlockOptions } from '@/src/CsBlock.ts'
export { CsDocComment } from '@/src/CsDocComment.ts'
export { CsAttribute, CsAttributes, type CsAttributeArgs } from '@/src/CsAttribute.ts'
export { CsProperty, type CsPropertyArgs } from '@/src/CsProperty.ts'
export { CsRecord } from '@/src/CsRecord.ts'
export { CsEnum, CsEnumMember, type CsEnumMemberArgs } from '@/src/CsEnum.ts'
export { CsHeritage } from '@/src/CsHeritage.ts'
export { CsAliasTarget } from '@/src/CsAliasTarget.ts'
export { CsGeneric, type CsGenericArgs } from '@/src/CsGeneric.ts'
export { CsNullable, type CsNullableArgs } from '@/src/CsNullable.ts'
export { CsQualifiedName, type CsQualifiedNameArgs } from '@/src/CsQualifiedName.ts'
export { CsParameter, type CsParameterArgs } from '@/src/CsParameter.ts'
export { CsMethodValue, type CsMethodValueArgs } from '@/src/CsMethodValue.ts'
export { CsMethodHead, CsVisibility, type CsMethodHeadArgs } from '@/src/CsMethodHead.ts'
export { CsClassValue, type CsClassValueArgs } from '@/src/CsClassValue.ts'
export { CsCallChain, type CsCallChainArgs } from '@/src/CsCallChain.ts'

export { CsName } from '@/src/CsName.ts'
export { CsNameScope } from '@/src/CsNameScope.ts'
export { toInlineTypeName } from '@/src/toInlineTypeName.ts'
export { findInlineType, type FindInlineTypeArgs } from '@/src/findInlineType.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { DEFAULT_NAMESPACE, toNamespaceFolder, toNamespaceName } from '@/src/toNamespaceName.ts'
export { csKeywords, csRecordMembers } from '@/src/keywords.ts'
