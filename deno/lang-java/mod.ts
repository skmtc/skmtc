/**
 * @module @skmtc/lang-java
 *
 * The Java target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection base from
 * this package writes Java. The package has three groups of exports:
 *
 * - The language seam: {@link java} (the `Lang`), {@link JavaSnippet},
 *   {@link JavaFile}, {@link JavaImport}, {@link JavaIdentifier},
 *   {@link JavaDefinition}, the `register` functions, and the projection
 *   bases: for a model, for an operation, and for an Index that is a
 *   class with a method for each operation.
 * - Producers for Java syntax. A declaration: {@link JavaRecord},
 *   {@link JavaEnum}, {@link JavaClass}, {@link JavaSealedInterface}, {@link JavaMethod},
 *   {@link JavaConstructor}, {@link JavaField}. A part of one:
 *   {@link JavaComponent}, {@link JavaEnumConstant},
 *   {@link JavaParameter}, {@link JavaAnnotation}, {@link JavaDoc},
 *   {@link JavaClause}, {@link JavaAssignment}, {@link JavaReturn}, {@link JavaNew},
 *   {@link JavaChain}. A type or a value where code writes it:
 *   {@link JavaTypeName}, {@link JavaNestedType}, {@link JavaMember},
 *   {@link JavaStringLiteral}, {@link JavaPathTemplate}. Layout:
 *   {@link JavaBlock}, {@link JavaIndented} and {@link JavaList}. Each is
 *   a class that stores its parts and renders them in `toString()`.
 * - Names: {@link JavaName}, {@link JavaNameScope}, {@link JavaPackage}.
 *
 * Each module also has an export path of its own:
 * `@skmtc/lang-java/JavaName`. Generated code targets Java 17 or later.
 */

/** The language id this package targets. */
export const langId = 'java' as const

/** File extensions this language package renders. */
export const fileExtensions = ['.java'] as const

export { java } from '@/src/JavaLang.ts'
export { JavaSnippet } from '@/src/JavaSnippet.ts'
export { JavaFile, GENERATED_NOTICE, type JavaFileArgs } from '@/src/JavaFile.ts'
export { JavaImport, type JavaImportArg, type JavaImportArgs } from '@/src/JavaImport.ts'
export {
  JavaIdentifier,
  isJavaIdentifier,
  type JavaIdentifierArgs,
  type JavaIdentifierType
} from '@/src/JavaIdentifier.ts'
export { JavaDefinition, type JavaDefinitionArgs } from '@/src/JavaDefinition.ts'
export {
  createMethod,
  createNestedType,
  createType,
  isJavaEntityType,
  toJavaEntityType,
  type JavaEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  toNestedTypes,
  claimNestedName,
  type ClaimNestedNameArgs,
  type JavaRegisterArgs,
  type JavaDefineAndRegisterArgs
} from '@/src/register.ts'
export type { JavaProjectionRegister } from '@/src/JavaProjectionRegister.ts'
export { toJavaModelProjectionBase } from '@/src/toJavaModelProjectionBase.ts'
export type { JavaModelProjectionInstance, JavaModelProjectionBaseClass } from '@/src/toJavaModelProjectionBase.ts'
export { toJavaOasOperationProjectionBase } from '@/src/toJavaOasOperationProjectionBase.ts'
export type { JavaOasOperationProjectionInstance, JavaOasOperationProjectionBaseClass } from '@/src/toJavaOasOperationProjectionBase.ts'
export { toJavaOasOperationIndexBase } from '@/src/toJavaOasOperationIndexBase.ts'
export type { JavaOasOperationIndexInstance, JavaOasOperationIndexBaseClass } from '@/src/toJavaOasOperationIndexBase.ts'

export { JavaList, type JavaListItem, type JavaListOptions } from '@/src/JavaList.ts'
export { JavaIndented, INDENT } from '@/src/JavaIndented.ts'
export { JavaBlock, type JavaBlockItem, type JavaBlockOptions } from '@/src/JavaBlock.ts'
export {
  JavaDoc,
  JavaDocLines,
  JavaDocParagraph,
  JavaDocParam,
  JavaDocParts,
  JavaDocReturn,
  JavaDocText,
  type JavaDocArgs,
  type JavaDocParamArgs
} from '@/src/JavaDoc.ts'
export {
  JavaAnnotation,
  JavaAnnotations,
  JavaElementArray,
  JavaElementValue,
  type JavaAnnotationArgs,
  type JavaElementValueArgs
} from '@/src/JavaAnnotation.ts'
export {
  JavaTypeName,
  JavaMember,
  type JavaMemberArgs,
  type JavaTypeNameArgs
} from '@/src/JavaTypeName.ts'
export { JavaNestedType, type JavaNestedTypeArgs } from '@/src/JavaNestedType.ts'
export {
  JavaRecord,
  JavaComponent,
  JavaComponents,
  type JavaComponentArgs,
  type JavaRecordArgs
} from '@/src/JavaRecord.ts'
export {
  JavaEnum,
  JavaEnumConstant,
  type JavaEnumArgs,
  type JavaEnumConstantArgs
} from '@/src/JavaEnum.ts'
export { JavaClass, type JavaClassArgs } from '@/src/JavaClass.ts'
export { JavaClause, type JavaClauseArgs } from '@/src/JavaClause.ts'
export { JavaSealedInterface, type JavaSealedInterfaceArgs } from '@/src/JavaSealedInterface.ts'
export { JavaField, type JavaFieldArgs } from '@/src/JavaField.ts'
export {
  JavaConstructor,
  JavaCompactConstructor,
  type JavaCompactConstructorArgs,
  type JavaConstructorArgs
} from '@/src/JavaConstructor.ts'
export {
  JavaMethod,
  JavaParameter,
  VOID,
  type JavaMethodArgs,
  type JavaParameterArgs
} from '@/src/JavaMethod.ts'
export {
  JavaAssignment,
  JavaNew,
  JavaReturn,
  type JavaAssignmentArgs,
  type JavaNewArgs
} from '@/src/JavaStatement.ts'
export { JavaChain, type JavaChainArgs } from '@/src/JavaChain.ts'
export { JavaPathTemplate } from '@/src/JavaPathTemplate.ts'
export { JavaStringLiteral } from '@/src/JavaStringLiteral.ts'

export { JavaName } from '@/src/JavaName.ts'
export { JavaNameScope } from '@/src/JavaNameScope.ts'
export {
  DEFAULT_PACKAGE,
  SOURCE_ROOT,
  JavaPackage,
  JavaPackagePart,
  type JavaPackageArgs
} from '@/src/JavaPackage.ts'
export { javaKeywords, javaObjectMethods } from '@/src/keywords.ts'
