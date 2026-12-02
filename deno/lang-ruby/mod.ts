/**
 * @module @skmtc/lang-ruby
 *
 * The Ruby target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes Ruby. The package has three groups of exports:
 *
 * - The language seam: {@link ruby} (the `Lang`), {@link RubySnippet},
 *   {@link RubyFile}, {@link RubyImport}, {@link RubyIdentifier},
 *   {@link RubyDefinition}, the `register` functions, and the projection
 *   bases for a model, for an operation and for an Index of operations.
 * - Producers for Ruby syntax: {@link RubyBody}, {@link RubyDoBlock},
 *   {@link RubyMethod}, {@link RubyMethodValue},
 *   {@link RubyKeywordParameter}, {@link RubyPositionalParameter},
 *   {@link RubyPathTemplate},
 *   {@link RubyArguments}, {@link RubyCall}, {@link RubyKeywordArgument},
 *   {@link RubySymbol}, {@link RubyYardParam}, {@link RubyYardReturn}, {@link RubyHash},
 *   {@link RubyPair}, {@link RubyReceiver}, {@link RubyIndented},
 *   {@link RubyList} and {@link RubyComment}. Each is a class that stores
 *   its parts and renders them in `toString()`.
 * - Names and literals: {@link RubyName}, {@link RubyNameScope},
 *   {@link toInlineConstantName}, {@link findInlineDefinition},
 *   {@link toStringLiteral} and {@link toNamespaceName}.
 *
 * Each module also has an export path of its own
 * (`@skmtc/lang-ruby/RubyName`). A generator imports from those paths.
 *
 * Generated code targets Ruby 3.2 or later.
 */

/** The language id this package targets. */
export const langId = 'ruby' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.rb'] as const

export { ruby } from '@/src/RubyLang.ts'
export { RubySnippet } from '@/src/RubySnippet.ts'
export {
  RubyFile,
  FROZEN_STRING_LITERAL,
  GENERATED_NOTICE,
  type RubyFileArgs
} from '@/src/RubyFile.ts'
export {
  RubyImport,
  type RubyImportArg,
  type RubyImportArgs,
  type RubyImportGroup
} from '@/src/RubyImport.ts'
export {
  RubyIdentifier,
  isRubyIdentifier,
  type RubyIdentifierArgs,
  type RubyIdentifierType
} from '@/src/RubyIdentifier.ts'
export {
  RubyDefinition,
  isRubyDocumented,
  type RubyDefinitionArgs,
  type RubyDocumented
} from '@/src/RubyDefinition.ts'
export {
  createClass,
  createConstant,
  createMethod,
  createModule,
  isRubyEntityType,
  toRubyEntityType,
  type CreateClassArgs,
  type RubyEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type RubyRegisterArgs,
  type RubyDefineAndRegisterArgs
} from '@/src/register.ts'
export { toRubyModelProjectionBase } from '@/src/toRubyModelProjectionBase.ts'
export { toRubyOasOperationProjectionBase } from '@/src/toRubyOasOperationProjectionBase.ts'
export { toRubyOasOperationIndexBase } from '@/src/toRubyOasOperationIndexBase.ts'

export { RubyList, type RubyListItem, type RubyListOptions } from '@/src/RubyList.ts'
export { RubyIndented } from '@/src/RubyIndented.ts'
export { RubyComment } from '@/src/RubyComment.ts'
export { RubyBody, type RubyBodyOptions } from '@/src/RubyBody.ts'
export { RubyDoBlock } from '@/src/RubyDoBlock.ts'
export {
  RubyMethod,
  RubyMethodValue,
  RubyParameters,
  RubyKeywordParameter,
  RubyPositionalParameter,
  type RubyMethodArgs,
  type RubyMethodValueArgs,
  type RubyKeywordParameterArgs,
  type RubyPositionalParameterArgs
} from '@/src/RubyMethod.ts'
export { RubyPathTemplate, type RubyPathTemplateArgs } from '@/src/RubyPathTemplate.ts'
export {
  RubyArguments,
  RubyCall,
  RubyKeywordArgument,
  type RubyCallArgs,
  type RubyKeywordArgumentArgs
} from '@/src/RubyArguments.ts'
export { RubySymbol } from '@/src/RubySymbol.ts'
export {
  RubyYardParam,
  RubyYardReturn,
  RubyYardText,
  type RubyYardParamArgs,
  type RubyYardReturnArgs
} from '@/src/RubyYard.ts'
export { RubyHash, RubyPair, type RubyPairArgs } from '@/src/RubyHash.ts'
export { RubyReceiver, type RubyReceiverArgs } from '@/src/RubyReceiver.ts'

export { RubyName } from '@/src/RubyName.ts'
export { RubyNameScope } from '@/src/RubyNameScope.ts'
export { toInlineConstantName } from '@/src/toInlineConstantName.ts'
export { findInlineDefinition, type FindInlineDefinitionArgs } from '@/src/findInlineDefinition.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { DEFAULT_NAMESPACE, toNamespaceFolder, toNamespaceName } from '@/src/toNamespaceName.ts'
export { rubyKeywords, rubyObjectMethods } from '@/src/keywords.ts'
