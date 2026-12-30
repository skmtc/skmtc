/**
 * @module @skmtc/lang-typescript
 *
 * The TypeScript target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection bases from
 * this package writes TypeScript. The package has three groups of exports:
 *
 * - The language seam: {@link typescript} (the `Lang`), {@link TsSnippet},
 *   {@link TsFile}, {@link TsImport}, {@link TsDefinition}, the `register`
 *   functions ({@link register} and {@link defineAndRegister}) and the
 *   projection bases: {@link toTsModelProjectionBase},
 *   {@link toTsOasOperationProjectionBase}, {@link toTsIndexBase}
 *   and {@link toTsWebhookProjectionBase}.
 * - Producers for TypeScript syntax: {@link FunctionParameter},
 *   {@link PathParams} and {@link TsClass}. Each is a class that stores its
 *   parts and renders them in `toString()`.
 * - Names: {@link TsIdentifier}, the `create` functions such as
 *   {@link createType}, and {@link sanitizeIdentifier}.
 */

/** The language id this package targets. */
export const langId = 'typescript' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.ts', '.tsx'] as const

export { typescript } from './src/tsLang.ts'
export { TsSnippet } from './src/TsSnippet.ts'
export {
  register,
  defineAndRegister,
  type TsRegisterArgs,
  type TsDefineAndRegisterArgs
} from './src/register.ts'
export type { TsProjectionRegister } from './src/TsProjectionRegister.ts'
export {
  toTsModelProjectionBase,
  type TsModelProjectionInstance,
  type TsModelProjectionBaseClass
} from './src/toTsModelProjectionBase.ts'
export {
  toTsOasOperationProjectionBase,
  type TsOasOperationProjectionInstance,
  type TsOasOperationProjectionBaseClass
} from './src/toTsOasOperationProjectionBase.ts'
export { toTsIndexBase, type TsIndexBaseClass, type TsIndexInstance } from './src/toTsIndexBase.ts'
export {
  toTsParamsProjectionBase,
  type TsParamsProjectionBaseClass,
  type TsParamsProjectionInstance
} from './src/toTsParamsProjectionBase.ts'
export { TsTypeAnnotation, type TsTypeAnnotationArgs } from './src/TsTypeAnnotation.ts'
export { TsMethodValue, type TsMethodValueArgs } from './src/TsMethodValue.ts'
export {
  toTsWebhookProjectionBase,
  type TsWebhookProjectionInstance,
  type TsWebhookProjectionBaseClass
} from './src/toTsWebhookProjectionBase.ts'
export { ReactRouterPathParams } from './src/ReactRouterPathParams.ts'
export { TsFile, type TsFileArgs } from './src/TsFile.ts'
export { TsDefinition, type TsDefinitionArgs } from './src/TsDefinition.ts'
export { TsImport, type TsImportSpecifier, type ImportNameArg } from './src/TsImport.ts'
export { TsDynamicImport, type TsDynamicImportArgs } from './src/TsDynamicImport.ts'
export { TsReExport } from './src/TsReExport.ts'
export {
  TsClass,
  TsProperty,
  TsMethod,
  TsConstructor,
  type TsClassArgs,
  type TsClassPropertyArgs,
  type TsMethodArgs,
  type TsConstructorArgs,
  type TsAccessibility
} from './src/TsClass.ts'
export { TsHeritage, type TsHeritageArgs, type TsHeritageSymbol } from './src/TsHeritage.ts'
export {
  TsIdentifier,
  toTsIdentifier,
  type TsIdentifierType,
  type TsIdentifierArgs
} from './src/TsIdentifier.ts'

// TypeScript syntax helpers + naming layer (moved from @skmtc/core — F5/F6)
export * from './src/FunctionParameter.ts'
export * from './src/PathParams.ts'
export * from './src/toPathParams.ts'
export * from './src/toPathTemplate.ts'
export * from './src/identifiers.ts'
export * from './src/keyValues.ts'
export * from './src/withDescription.ts'
export * from './src/sanitizePropertyName.ts'
export * from './src/sanitize.ts'
export * from './src/sanitizeIdentifier.ts'
export * from './src/toParameterVariable.ts'
export * from './src/patterns.ts'
export {
  createVariable,
  createType,
  createClass,
  createInterface,
  createNamespace,
  createProperty,
  createMethod,
  toTsKeyword,
  toTsEntityType,
  isTsEntityType,
  isBlockType,
  isTypeOnly,
  isMemberType,
  type TsEntityType,
  type CreatePropertyArgs,
  type CreateVariableArgs,
  type CreateTypeArgs,
  type CreateDeclarationArgs
} from './src/createIdentifier.ts'
