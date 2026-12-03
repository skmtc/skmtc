/**
 * @module @skmtc/lang-scala
 *
 * The Scala target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes Scala. The package has three groups of exports,
 * and each module has an export path of its own
 * (`@skmtc/lang-scala/ScalaSnippet`):
 *
 * - The language seam: {@link scala} (the `Lang`), {@link ScalaSnippet},
 *   {@link ScalaFile}, {@link ScalaImport}, {@link ScalaIdentifier},
 *   {@link ScalaDefinition}, the `register` functions and the three
 *   projection bases.
 * - Producers for Scala syntax: {@link ScalaCaseClass}, {@link ScalaParameter},
 *   {@link ScalaEnum}, {@link ScalaEnumCase}, {@link ScalaObject},
 *   {@link ScalaOption}, {@link ScalaGeneric}, {@link ScalaQualified},
 *   {@link ScalaIndented}, {@link ScalaList}, {@link ScalaDoc},
 *   {@link ScalaClass}, {@link ScalaTrait}, {@link ScalaMembers},
 *   {@link ScalaMethod} and {@link ScalaChain}. Each is a class that stores
 *   its parts and renders them in `toString()`.
 * - Names and literals: {@link ScalaName}, {@link ScalaNameScope},
 *   {@link scalaTypes}, {@link toStringLiteral}, {@link toPackageName},
 *   {@link toGeneratedPath}.
 *
 * Generated code targets Scala 3.3 or later.
 */

/** The language id this package targets. */
export const langId = 'scala' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.scala'] as const

export { scala } from '@/src/ScalaLang.ts'
export { ScalaSnippet } from '@/src/ScalaSnippet.ts'
export { GENERATED_NOTICE, ScalaFile, type ScalaFileArgs } from '@/src/ScalaFile.ts'
export {
  hasScalaImportFields,
  ScalaImport,
  type ScalaImportArgs,
  type ScalaImportFields,
  WILDCARD,
} from '@/src/ScalaImport.ts'
export {
  isScalaIdentifier,
  ScalaIdentifier,
  type ScalaIdentifierArgs,
  type ScalaIdentifierType,
} from '@/src/ScalaIdentifier.ts'
export {
  isScalaDocumented,
  ScalaDefinition,
  type ScalaDefinitionArgs,
  type ScalaDocumented,
} from '@/src/ScalaDefinition.ts'
export {
  createCaseClass,
  createClass,
  createDef,
  createEnum,
  createTrait,
  createType,
  isScalaEntityType,
  type ScalaEntityType,
  toScalaEntityType,
} from '@/src/createIdentifier.ts'
export {
  defineAndRegister,
  register,
  type ScalaDefineAndRegisterArgs,
  type ScalaRegisterArgs,
} from '@/src/register.ts'
export type { ScalaProjectionRegister } from '@/src/ScalaProjectionRegister.ts'
export { toScalaModelProjectionBase } from '@/src/toScalaModelProjectionBase.ts'
export type { ScalaModelProjectionInstance, ScalaModelProjectionBaseClass } from '@/src/toScalaModelProjectionBase.ts'
export { toScalaOasOperationProjectionBase } from '@/src/toScalaOasOperationProjectionBase.ts'
export type { ScalaOasOperationProjectionInstance, ScalaOasOperationProjectionBaseClass } from '@/src/toScalaOasOperationProjectionBase.ts'
export { toScalaOasOperationIndexBase } from '@/src/toScalaOasOperationIndexBase.ts'
export type { ScalaOasOperationIndexInstance, ScalaOasOperationIndexBaseClass } from '@/src/toScalaOasOperationIndexBase.ts'

export { ScalaList, type ScalaListItem, type ScalaListOptions } from '@/src/ScalaList.ts'
export { ScalaIndented, type ScalaIndentedOptions } from '@/src/ScalaIndented.ts'
export {
  ScalaDoc,
  type ScalaDocArgs,
  ScalaDocParam,
  type ScalaDocParamArgs,
} from '@/src/ScalaDoc.ts'
export { ScalaOption, type ScalaOptionArgs } from '@/src/ScalaOption.ts'
export { ScalaGeneric, type ScalaGenericArgs } from '@/src/ScalaGeneric.ts'
export { ScalaCaseClass } from '@/src/ScalaCaseClass.ts'
export { ScalaParameter, type ScalaParameterArgs } from '@/src/ScalaParameter.ts'
export { ScalaQualified, type ScalaQualifiedArgs } from '@/src/ScalaQualified.ts'
export {
  ScalaEnum,
  type ScalaEnumArgs,
  ScalaEnumCase,
  type ScalaEnumCaseArgs,
} from '@/src/ScalaEnum.ts'
export { ScalaObject, type ScalaObjectArgs } from '@/src/ScalaObject.ts'
export { ScalaMembers } from '@/src/ScalaMembers.ts'
export { ScalaClass, type ScalaClassArgs } from '@/src/ScalaClass.ts'
export { ScalaTrait, type ScalaTraitArgs } from '@/src/ScalaTrait.ts'
export { ScalaMethod, type ScalaMethodArgs, ScalaParameters } from '@/src/ScalaMethod.ts'
export { ScalaChain, type ScalaChainArgs } from '@/src/ScalaChain.ts'

export { ScalaName } from '@/src/ScalaName.ts'
export { ScalaNameScope } from '@/src/ScalaNameScope.ts'
export { scalaTypes } from '@/src/scalaTypes.ts'
export { toGeneratedPath } from '@/src/toGeneratedPath.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { DEFAULT_PACKAGE, toPackageFolder, toPackageName } from '@/src/toPackageName.ts'
export { scalaKeywords, scalaMemberNames } from '@/src/keywords.ts'
