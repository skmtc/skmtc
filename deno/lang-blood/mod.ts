/**
 * @module @skmtc/lang-blood
 *
 * The Blood target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection bases from
 * this package writes Blood. The package has three groups of exports:
 *
 * - The language seam: {@link blood} (the `Lang`), {@link BloodSnippet},
 *   {@link BloodFile}, {@link BloodImport}, {@link BloodIdentifier},
 *   {@link BloodDefinition}, the `register` functions and the three
 *   projection bases.
 * - Producers for Blood syntax: {@link BloodField}, {@link BloodVariant},
 *   {@link BloodVec}, {@link BloodMap}, {@link BloodOption},
 *   {@link BloodAttribute}, {@link BloodNamedArgument},
 *   {@link BloodTraitImpl}, {@link BloodBlock}, {@link BloodIndented},
 *   and {@link BloodDocComment}. Each is a class that stores its parts and
 *   renders them in `toString()`. A list is the `List` of `@skmtc/core`.
 * - Names and literals: {@link BloodName}, {@link BloodNameScope},
 *   {@link BloodStringLiteral}, {@link toNamespace}.
 *
 * Generated code targets Blood 0.0.26.
 */

/** The language id this package targets. */
export const langId = 'blood' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.blood'] as const

export { blood } from '@/src/BloodLang.ts'
export { BloodSnippet } from '@/src/BloodSnippet.ts'
export {
  BloodFile,
  BloodFileDefinitions,
  BloodNamespaceLine,
  GENERATED_NOTICE,
  type BloodFileArgs
} from '@/src/BloodFile.ts'
export { BloodImport } from '@/src/BloodImport.ts'
export {
  BloodIdentifier,
  isBloodIdentifier,
  type BloodIdentifierArgs,
  type BloodIdentifierType
} from '@/src/BloodIdentifier.ts'
export {
  BloodDefinition,
  isBloodAttributed,
  isBloodImplemented,
  type BloodAttributed,
  type BloodDefinitionArgs,
  type BloodImplemented
} from '@/src/BloodDefinition.ts'
export {
  createEnum,
  createFunction,
  createImpl,
  createService,
  createStruct,
  isBloodEntityType,
  toBloodEntityType,
  type BloodEntityType
} from '@/src/createIdentifier.ts'
export {
  defineAndRegister,
  register,
  type BloodDefineAndRegisterArgs,
  type BloodRegisterArgs
} from '@/src/register.ts'
export type { BloodProjectionRegister } from '@/src/BloodProjectionRegister.ts'
export {
  toBloodModelProjectionBase,
  type BloodModelProjectionBaseClass,
  type BloodModelProjectionInstance
} from '@/src/toBloodModelProjectionBase.ts'
export {
  toBloodOasOperationProjectionBase,
  type BloodOasOperationProjectionBaseClass,
  type BloodOasOperationProjectionInstance
} from '@/src/toBloodOasOperationProjectionBase.ts'
export {
  toBloodIndexBase,
  type BloodIndexBaseClass,
  type BloodIndexInstance
} from '@/src/toBloodIndexBase.ts'
export {
  toBloodParamsProjectionBase,
  type BloodParamsProjectionBaseClass,
  type BloodParamsProjectionInstance
} from '@/src/toBloodParamsProjectionBase.ts'
export {
  BloodAttribute,
  BloodNamedArgument,
  type BloodAttributeArgs,
  type BloodNamedArgumentArgs
} from '@/src/BloodAttribute.ts'
export { BloodBlock, type BloodBlockOptions } from '@/src/BloodBlock.ts'
export { BloodDocComment } from '@/src/BloodDocComment.ts'
export { BloodMap, BloodOption, BloodVec } from '@/src/BloodGeneric.ts'
export { BloodIndented } from '@/src/BloodIndented.ts'
export {
  BloodField,
  BloodVariant,
  type BloodFieldArgs,
  type BloodVariantArgs
} from '@/src/BloodMember.ts'
export { BloodName } from '@/src/BloodName.ts'
export { BloodNameScope } from '@/src/BloodNameScope.ts'
export { BloodStringLiteral } from '@/src/BloodStringLiteral.ts'
export { BloodTraitImpl, type BloodTraitImplArgs } from '@/src/BloodTraitImpl.ts'
export { bloodKeywords, bloodManifestNames, bloodReservedTypeNames } from '@/src/keywords.ts'
export { DEFAULT_NAMESPACE, toNamespace } from '@/src/toNamespace.ts'
