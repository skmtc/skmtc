/**
 * @module @skmtc/lang-go
 *
 * The Go target-language layer for Skmtc generators.
 *
 * A generator that imports its snippet base and its projection bases from
 * this package writes Go. The package has three groups of exports:
 *
 * - The language seam: {@link go} (the `Lang`), {@link GoSnippet},
 *   {@link GoFile}, {@link GoImport}, {@link GoIdentifier},
 *   {@link GoDefinition}, the `register` functions and the three
 *   projection bases.
 * - Producers for Go syntax: {@link GoStruct}, {@link GoField},
 *   {@link GoTag}, {@link GoOmitTag}, {@link GoFunctionValue}, {@link GoParameter},
 *   {@link GoBlock}, {@link GoIf}, {@link GoIndented}, {@link GoList},
 *   {@link GoPointer}, {@link GoConstBlock}, {@link GoMethodSet},
 *   {@link GoPathFormat} and {@link GoComment}. Each is a class that stores its parts and renders
 *   them in `toString()`.
 * - Names and literals: {@link GoName}, {@link GoNameScope},
 *   {@link toInlineTypeName}, {@link findInlineType},
 *   {@link toStringLiteral}, {@link isJsonTagName},
 *   {@link toPackageName}.
 *
 * Generated code targets Go 1.24 or later.
 */

/** The language id this package targets. */
export const langId = "go" as const;

/** File extensions this language package renders. */
export const fileExtensions = [".go"] as const;

export { go } from "@/src/GoLang.ts";
export { GoSnippet } from "@/src/GoSnippet.ts";
export { GENERATED_NOTICE, GoFile, type GoFileArgs } from "@/src/GoFile.ts";
export {
  GoImport,
  type GoImportArg,
  type GoImportArgs,
  type GoImportGroup,
} from "@/src/GoImport.ts";
export {
  GoIdentifier,
  type GoIdentifierArgs,
  type GoIdentifierType,
  isGoIdentifier,
  RECEIVER,
} from "@/src/GoIdentifier.ts";
export {
  GoDefinition,
  type GoDefinitionArgs,
  type GoDocumented,
  isGoDocumented,
} from "@/src/GoDefinition.ts";
export {
  createAlias,
  createFunction,
  createMethod,
  type CreateMethodArgs,
  createType,
  type GoEntityType,
  isGoEntityType,
  toGoEntityType,
} from "@/src/createIdentifier.ts";
export {
  defineAndRegister,
  type GoDefineAndRegisterArgs,
  type GoRegisterArgs,
  register,
} from "@/src/register.ts";
export { toGoModelProjectionBase } from "@/src/toGoModelProjectionBase.ts";
export { toGoOasOperationProjectionBase } from "@/src/toGoOasOperationProjectionBase.ts";
export { toGoOasOperationIndexBase } from "@/src/toGoOasOperationIndexBase.ts";

export { GoList, type GoListItem, type GoListOptions } from "@/src/GoList.ts";
export { GoIndented } from "@/src/GoIndented.ts";
export { GoBlock, type GoBlockOptions } from "@/src/GoBlock.ts";
export { GoIf, type GoIfArgs } from "@/src/GoIf.ts";
export { GoComment } from "@/src/GoComment.ts";
export { GoPointer, type GoPointerArgs } from "@/src/GoPointer.ts";
export {
  GoField,
  type GoFieldArgs,
  GoOmitTag,
  GoStruct,
  GoTag,
  type GoTagArgs,
  GoTags,
  isJsonTagName,
} from "@/src/GoStruct.ts";
export {
  GoFunctionValue,
  type GoFunctionValueArgs,
  GoParameter,
  type GoParameterArgs,
  GoResults,
} from "@/src/GoFunctionValue.ts";
export {
  GoConstant,
  type GoConstantArgs,
  GoConstBlock,
  type GoConstBlockArgs,
} from "@/src/GoConstBlock.ts";
export { GoMethodSet, type GoMethodSetArgs } from "@/src/GoMethodSet.ts";
export { GoPathFormat } from "@/src/GoPathFormat.ts";

export { GoName } from "@/src/GoName.ts";
export { GoNameScope } from "@/src/GoNameScope.ts";
export { toInlineTypeName } from "@/src/toInlineTypeName.ts";
export {
  findInlineType,
  type FindInlineTypeArgs,
} from "@/src/findInlineType.ts";
export { toStringLiteral } from "@/src/toStringLiteral.ts";
export {
  DEFAULT_PACKAGE,
  toPackageFolder,
  toPackageName,
} from "@/src/toPackageName.ts";
export {
  goBuildTargets,
  goInitialisms,
  goKeywords,
  goPredeclared,
} from "@/src/keywords.ts";
