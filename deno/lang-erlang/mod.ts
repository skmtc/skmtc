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
 *   bases for a model, an operation and an Index.
 * - Producers for Erlang syntax: {@link ErlangList},
 *   {@link ErlangIndented}, {@link ErlangComment}, {@link ErlangDoc},
 *   {@link ErlangAtom}, {@link ErlangClause}, {@link ErlangCase},
 *   {@link ErlangFun}, {@link ErlangFunction}, {@link ErlangModule} and
 *   {@link ErlangMapType}. Each is a class that
 *   stores its parts and renders them in `toString()`.
 * - Names and literals: {@link ErlangName}, {@link toModuleName},
 *   {@link toStringLiteral}, {@link toBinaryLiteral} and the reserved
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
  ErlangExport,
  GENERATED_NOTICE,
  type ErlangFileArgs,
  type ErlangExportArgs
} from '@/src/ErlangFile.ts'
export { ErlangImport, type ErlangImportArgs } from '@/src/ErlangImport.ts'
export {
  ErlangIdentifier,
  isErlangIdentifier,
  type ErlangIdentifierArgs,
  type ErlangIdentifierType
} from '@/src/ErlangIdentifier.ts'
export { ErlangDefinition, type ErlangDefinitionArgs } from '@/src/ErlangDefinition.ts'
export {
  createFunction,
  createModule,
  createType,
  isErlangEntityType,
  toErlangEntityType,
  type CreateFunctionArgs,
  type ErlangEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type ErlangRegisterArgs,
  type ErlangDefineAndRegisterArgs
} from '@/src/register.ts'
export { toErlangModelProjectionBase } from '@/src/toErlangModelProjectionBase.ts'
export { toErlangOasOperationProjectionBase } from '@/src/toErlangOasOperationProjectionBase.ts'
export { toErlangOasOperationIndexBase } from '@/src/toErlangOasOperationIndexBase.ts'

export { ErlangList, type ErlangListItem, type ErlangListOptions } from '@/src/ErlangList.ts'
export { ErlangIndented } from '@/src/ErlangIndented.ts'
export { ErlangComment } from '@/src/ErlangComment.ts'
export { ErlangDoc, type ErlangDocArgs } from '@/src/ErlangDoc.ts'
export { ErlangAtom } from '@/src/ErlangAtom.ts'
export { ErlangClause, type ErlangClauseArgs } from '@/src/ErlangClause.ts'
export { ErlangCase, type ErlangCaseArgs } from '@/src/ErlangCase.ts'
export { ErlangFun } from '@/src/ErlangFun.ts'
export {
  ErlangFunction,
  type ErlangFunctionArgs,
  type ErlangParameter
} from '@/src/ErlangFunction.ts'
export { ErlangModule, type ErlangModuleArgs } from '@/src/ErlangModule.ts'
export { ErlangMapType } from '@/src/ErlangMapType.ts'

export { ErlangName } from '@/src/ErlangName.ts'
export { toModuleName } from '@/src/toModuleName.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { toBinaryLiteral } from '@/src/toBinaryLiteral.ts'
export { erlangReservedWords, isPlainAtom } from '@/src/keywords.ts'
