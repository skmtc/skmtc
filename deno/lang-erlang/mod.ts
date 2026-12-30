/**
 * @module @skmtc/lang-erlang
 *
 * The Erlang target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes Erlang. The package has three groups of exports:
 *
 * - The language seam: {@link erlang} (the `Lang`), {@link ErlangSnippet},
 *   {@link ErlangFile}, {@link ErlangImport}, {@link ErlangIdentifier},
 *   {@link ErlangDefinition}, the `register` functions and the projection
 *   bases for a model, an operation and a definition that its params name.
 * - Producers for Erlang syntax. Each is a class that stores its parts and
 *   renders them in `toString()`: layout ({@link ErlangIndented}), documentation ({@link ErlangComment},
 *   {@link ErlangDoc}), literals ({@link ErlangAtom}, {@link ErlangBinary},
 *   {@link ErlangString}, {@link ErlangVariable}), types
 *   ({@link ErlangRemoteType}, {@link ErlangLocalType}), expressions
 *   ({@link ErlangCall}, {@link ErlangRemoteCall}, {@link ErlangFunRef}, {@link ErlangRemoteFunRef},
 *   {@link ErlangTuple}, {@link ErlangMap}, {@link ErlangMapUpdate},
 *   {@link ErlangAssociation}, {@link ErlangExactAssociation},
 *   {@link ErlangCase}, {@link ErlangClause}, {@link ErlangFun}) and
 *   {@link ErlangFunction}.
 * - Names: {@link ErlangName}, {@link toModuleName} and the reserved
 *   words.
 *
 * Each module also has an export path of its own
 * (`@skmtc/lang-erlang/ErlangAtom`). A generator imports those, and not
 * this file.
 *
 * Generated code targets Erlang/OTP 27 or later.
 */

/** The language id this package targets. */
export const langId = 'erlang' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.erl'] as const

export { erlang, MODULE_SCOPE } from '@/src/ErlangLang.ts'
export { ErlangSnippet } from '@/src/ErlangSnippet.ts'
export {
  ErlangFile,
  type ErlangFileArgs,
  ErlangFileDefinitions,
  GENERATED_NOTICE,
} from '@/src/ErlangFile.ts'
export { ErlangExport, type ErlangExportArgs, ErlangExportLines } from '@/src/ErlangExport.ts'
export { ErlangSignature, type ErlangSignatureArgs } from '@/src/ErlangSignature.ts'
export { ErlangImport, type ErlangImportArgs } from '@/src/ErlangImport.ts'
export {
  ErlangIdentifier,
  type ErlangIdentifierArgs,
  type ErlangIdentifierType,
  isErlangIdentifier,
} from '@/src/ErlangIdentifier.ts'
export { ErlangDefinition, type ErlangDefinitionArgs } from '@/src/ErlangDefinition.ts'
export {
  createFunction,
  type CreateFunctionArgs,
  createModule,
  createType,
  type ErlangEntityType,
  isErlangEntityType,
  toErlangEntityType,
} from '@/src/createIdentifier.ts'
export {
  defineAndRegister,
  type ErlangDefineAndRegisterArgs,
  type ErlangRegisterArgs,
  register,
} from '@/src/register.ts'
export type { ErlangProjectionRegister } from '@/src/ErlangProjectionRegister.ts'
export { toErlangModelProjectionBase } from '@/src/toErlangModelProjectionBase.ts'
export type { ErlangModelProjectionInstance, ErlangModelProjectionBaseClass } from '@/src/toErlangModelProjectionBase.ts'
export { toErlangOasOperationProjectionBase } from '@/src/toErlangOasOperationProjectionBase.ts'
export type { ErlangOasOperationProjectionInstance, ErlangOasOperationProjectionBaseClass } from '@/src/toErlangOasOperationProjectionBase.ts'
export { toErlangParamsProjectionBase } from '@/src/toErlangParamsProjectionBase.ts'
export type { ErlangParamsProjectionBaseClass, ErlangParamsProjectionInstance } from '@/src/toErlangParamsProjectionBase.ts'

export { ErlangIndented } from '@/src/ErlangIndented.ts'
export { ErlangComment, ErlangCommentLine } from '@/src/ErlangComment.ts'
export { ErlangDoc, type ErlangDocArgs } from '@/src/ErlangDoc.ts'
export { ErlangAtom } from '@/src/ErlangAtom.ts'
export { ErlangBinary } from '@/src/ErlangBinary.ts'
export { ErlangString } from '@/src/ErlangString.ts'
export { ErlangQuoted, type ErlangQuotedArgs } from '@/src/ErlangQuoted.ts'
export { ErlangVariable, type ErlangVariableArgs } from '@/src/ErlangVariable.ts'
export { ErlangRemoteType, type ErlangRemoteTypeArgs } from '@/src/ErlangRemoteType.ts'
export { ErlangLocalType } from '@/src/ErlangLocalType.ts'
export {
  ErlangCall,
  type ErlangCallArgs,
  ErlangRemoteCall,
  type ErlangRemoteCallArgs,
} from '@/src/ErlangCall.ts'
export {
  ErlangFunRef,
  type ErlangFunRefArgs,
  ErlangRemoteFunRef,
  type ErlangRemoteFunRefArgs,
} from '@/src/ErlangFunRef.ts'
export { ErlangTuple } from '@/src/ErlangTuple.ts'
export { ErlangMap, ErlangMapUpdate, type ErlangMapUpdateArgs } from '@/src/ErlangMap.ts'
export {
  ErlangAssociation,
  type ErlangAssociationArgs,
  ErlangExactAssociation,
} from '@/src/ErlangAssociation.ts'
export { ErlangClause, type ErlangClauseArgs } from '@/src/ErlangClause.ts'
export { ErlangCase, type ErlangCaseArgs } from '@/src/ErlangCase.ts'
export { ErlangFun } from '@/src/ErlangFun.ts'
export {
  ErlangFunction,
  type ErlangFunctionArgs,
  ErlangParameter,
  type ErlangParameterArgs,
} from '@/src/ErlangFunction.ts'

export { ErlangName } from '@/src/ErlangName.ts'
export { toModuleName } from '@/src/toModuleName.ts'
export { erlangReservedWords, isPlainAtom } from '@/src/keywords.ts'
