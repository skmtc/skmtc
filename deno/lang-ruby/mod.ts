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
 *   {@link RubySymbol}, {@link RubyYardParam}, {@link RubyYardReturn},
 *   {@link RubyYardAttribute}, {@link RubyYardArray}, {@link RubyYardHash},
 *   {@link RubyYardNilable}, {@link RubyYardUnion}, {@link RubyHash},
 *   {@link RubyPair},
 *   {@link RubyArray}, {@link RubyReceiver}, {@link RubySend},
 *   {@link RubyBlockCall}, {@link RubyGuarded}, {@link RubyHashRead},
 *   {@link RubyLocal}, {@link RubyInstanceVariable}, {@link RubyNil},
 *   {@link RubyAssignment}, {@link RubyMemoized}, {@link RubyString},
 *   {@link RubyFallback}, {@link RubyTernary},
 *   {@link RubyCase}, {@link RubyWhen}, {@link RubyTopConstant},
 *   {@link RubyConstantRef}, {@link RubyIndented}, {@link RubyList} and
 *   {@link RubyComment}. Each is a class that stores its parts and
 *   renders them in `toString()`.
 * - Names and literals: {@link RubyName}, {@link RubyNameScope},
 *   {@link RubyNamespace}, {@link RubyRootNamespace},
 *   {@link toInlineConstantName} and {@link toStringLiteral}.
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
  RubyFrozenStringLiteral,
  RubyGeneratedNotice,
  type RubyFileArgs
} from '@/src/RubyFile.ts'
export {
  RubyAutoload,
  RubyImport,
  RubyRequire,
  type RubyAutoloadArgs,
  type RubyImportArg,
  type RubyImportArgs,
  type RubyImportGroup
} from '@/src/RubyImport.ts'
export { RubyNamespace, RubyRootNamespace, DEFAULT_NAMESPACE } from '@/src/RubyNamespace.ts'
export {
  RubyConstantRef,
  RubyNestedConstant,
  RubyTopConstant,
  type RubyConstantRefArgs,
  type RubyNestedConstantArgs
} from '@/src/RubyConstant.ts'
export {
  RubyAssignment,
  RubyBlockCall,
  RubyGuarded,
  RubyHashRead,
  RubyInlineArguments,
  RubyInstanceVariable,
  RubyLocal,
  RubyMemoized,
  RubyNil,
  RubySend,
  type RubyAssignmentArgs,
  type RubyBlockCallArgs,
  type RubyGuardedArgs,
  type RubyHashReadArgs,
  type RubyMemoizedArgs,
  type RubySendArgs
} from '@/src/RubyExpression.ts'
export {
  RubyCase,
  RubyFallback,
  RubyString,
  RubyTernary,
  RubyWhen,
  type RubyCaseArgs,
  type RubyFallbackArgs,
  type RubyTernaryArgs,
  type RubyWhenArgs
} from '@/src/RubyControl.ts'
export { RubyArray } from '@/src/RubyArray.ts'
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
export type { RubyProjectionRegister } from '@/src/RubyProjectionRegister.ts'
export { toRubyModelProjectionBase } from '@/src/toRubyModelProjectionBase.ts'
export type { RubyModelProjectionInstance, RubyModelProjectionBaseClass } from '@/src/toRubyModelProjectionBase.ts'
export { toRubyOasOperationProjectionBase } from '@/src/toRubyOasOperationProjectionBase.ts'
export type { RubyOasOperationProjectionInstance, RubyOasOperationProjectionBaseClass } from '@/src/toRubyOasOperationProjectionBase.ts'
export { toRubyOasOperationIndexBase } from '@/src/toRubyOasOperationIndexBase.ts'
export type { RubyOasOperationIndexInstance, RubyOasOperationIndexBaseClass } from '@/src/toRubyOasOperationIndexBase.ts'

export {
  RubyLateList,
  RubyList,
  type RubyListItem,
  type RubyListOptions
} from '@/src/RubyList.ts'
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
  RubySplat,
  RubySuper,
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
  RubyYardArray,
  RubyYardAttribute,
  RubyYardHash,
  RubyYardNilable,
  RubyYardParam,
  RubyYardReturn,
  RubyYardText,
  RubyYardUnion,
  type RubyYardAttributeArgs,
  type RubyYardNilableArgs,
  type RubyYardParamArgs,
  type RubyYardReturnArgs
} from '@/src/RubyYard.ts'
export { RubyHash, RubyPair, type RubyPairArgs } from '@/src/RubyHash.ts'
export { RubyReceiver, type RubyReceiverArgs } from '@/src/RubyReceiver.ts'

export { RubyName } from '@/src/RubyName.ts'
export { RubyNameScope } from '@/src/RubyNameScope.ts'
export { toInlineConstantName } from '@/src/toInlineConstantName.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export { rubyKeywords, rubyObjectMethods } from '@/src/keywords.ts'
