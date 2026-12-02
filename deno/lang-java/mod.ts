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
 *   {@link JavaDefinition}, the `register` functions and the model
 *   projection base.
 * - Producers for Java syntax: {@link JavaRecord}, {@link JavaComponent},
 *   {@link JavaEnum}, {@link JavaEnumConstant}, {@link JavaAnnotation},
 *   {@link JavaAnnotations}, {@link JavaTypeName}, {@link JavaDoc},
 *   {@link JavaDocParam}, {@link JavaBlock}, {@link JavaIndented} and
 *   {@link JavaList}. Each is a class that stores its parts and renders
 *   them in `toString()`.
 * - Names and literals: {@link JavaName}, {@link JavaNameScope},
 *   {@link toInlineTypeName}, {@link findInlineType},
 *   {@link toStringLiteral}, {@link toPackageName}.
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
export {
  JavaDefinition,
  isJavaAnnotated,
  isJavaDocumented,
  type JavaAnnotated,
  type JavaDefinitionArgs,
  type JavaDocumented
} from '@/src/JavaDefinition.ts'
export {
  createClass,
  createEnum,
  createInterface,
  createRecord,
  isJavaEntityType,
  toJavaEntityType,
  type JavaEntityType
} from '@/src/createIdentifier.ts'
export {
  register,
  defineAndRegister,
  type JavaRegisterArgs,
  type JavaDefineAndRegisterArgs
} from '@/src/register.ts'
export { toJavaModelProjectionBase } from '@/src/toJavaModelProjectionBase.ts'

export { JavaList, type JavaListItem, type JavaListOptions } from '@/src/JavaList.ts'
export { JavaIndented, INDENT } from '@/src/JavaIndented.ts'
export { JavaBlock, type JavaBlockOptions } from '@/src/JavaBlock.ts'
export {
  JavaDoc,
  JavaDocParam,
  JavaDocText,
  type JavaDocArgs,
  type JavaDocParamArgs
} from '@/src/JavaDoc.ts'
export { JavaAnnotation, JavaAnnotations, type JavaAnnotationArgs } from '@/src/JavaAnnotation.ts'
export { JavaTypeName, type JavaTypeNameArgs } from '@/src/JavaTypeName.ts'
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
  JavaEnumConstants,
  type JavaEnumArgs,
  type JavaEnumConstantArgs
} from '@/src/JavaEnum.ts'

export { JavaName } from '@/src/JavaName.ts'
export { JavaNameScope } from '@/src/JavaNameScope.ts'
export { toInlineTypeName } from '@/src/toInlineTypeName.ts'
export { findInlineType, type FindInlineTypeArgs } from '@/src/findInlineType.ts'
export { toStringLiteral } from '@/src/toStringLiteral.ts'
export {
  DEFAULT_PACKAGE,
  SOURCE_ROOT,
  toPackageFolder,
  toPackageName
} from '@/src/toPackageName.ts'
export { javaKeywords, javaObjectMethods } from '@/src/keywords.ts'
