import invariant from 'tiny-invariant'
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { JavaFile } from '@/src/JavaFile.ts'
import { JavaImport, type JavaImportArg } from '@/src/JavaImport.ts'
import { JavaDefinition } from '@/src/JavaDefinition.ts'
import type { JavaIdentifier } from '@/src/JavaIdentifier.ts'

/**
 * What a Java generator can register in a file.
 *
 * There is no `reExports` field: Java has no re-export.
 */
export type JavaRegisterArgs = {
  /**
   * The types that the file imports, by their full names:
   * `['java.util.List', 'java.time.OffsetDateTime']`. A type of
   * `java.lang` (`String`, `Long`) gets no import line.
   */
  imports?: JavaImportArg[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above the `package` line. It replaces
   * the line that says the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * The {@link JavaFile} at `destinationPath`: found, or made on the first
 * call. It throws when the file exists and another language made it.
 */
const toJavaFile = (context: GenerateContextType, destinationPath: string): JavaFile => {
  const file =
    context.getFile(destinationPath) ??
    context.addFile(
      new JavaFile({
        path: normalizeWorkspacePath(destinationPath),
        settings: context.settings
      })
    )

  invariant(
    file instanceof JavaFile,
    `Cannot register Java content into '${file.path}': another language made the file`
  )

  return file
}

/**
 * Java's register function, behind
 * {@link import('@/src/JavaSnippet.ts').JavaSnippet}'s `register` and the
 * projection bases.
 *
 * It makes the {@link JavaFile} on the first write, changes the concise
 * imports into {@link JavaImport} objects, and passes them to the engine.
 */
export const register = (
  context: GenerateContextType,
  args: JavaRegisterArgs & { destinationPath: string }
): void => {
  context.register({
    imports: (args.imports ?? []).map(name => new JavaImport({ name })),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: toJavaFile(context, args.destinationPath).path
  })
}

/** Arguments for {@link defineAndRegister}. */
export type JavaDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: JavaIdentifier
  value: Value
  destinationPath: string
}

/**
 * Makes a {@link JavaDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Call
 * `context.findDefinition` before it where one definition must serve
 * many callers.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: JavaDefineAndRegisterArgs<Value>
): JavaDefinition<Value> => {
  const definition = new JavaDefinition({ context, identifier, value })

  register(context, { definitions: [definition], destinationPath })

  return definition
}

/**
 * The types that the type of the file at `destinationPath` declares in
 * its body: each definition of the kind `nestedType` that is registered
 * in the file.
 *
 * The list grows while the engine generates. Give it to the `members` of
 * the declaration of the file (a `JavaRecord`, a `JavaClass`), which
 * reads it when it renders:
 *
 * ```ts fragment
 * new JavaRecord({ name, components, members: [toNestedTypes(context, exportPath)] })
 * ```
 *
 * A file whose declaration does not take the list loses its nested
 * types.
 */
export const toNestedTypes = (
  context: GenerateContextType,
  destinationPath: string
): DefinitionBase[] => toJavaFile(context, destinationPath).nestedTypes

/** Arguments for {@link claimNestedName}. */
export type ClaimNestedNameArgs = {
  /** The file whose type declares the nested type. */
  destinationPath: string
  /** The name that the nested type asks for. */
  name: string
  /**
   * The simple names of the other types that the file can read: the
   * types of its package, and the types it imports. A nested type of one
   * of these names would hide that type in the file.
   */
  hidden?: ReadonlySet<string>
}

/**
 * Takes the name of a nested type of the file at `destinationPath`:
 * `name`, or `name` with a number when the file cannot have it.
 *
 * The nested types of a file are in one body, so each needs a name of
 * its own. A nested type also cannot have the name of the type of the
 * file, or a name in `hidden`.
 *
 * Call it once for each nested type, before you make its declaration:
 *
 * ```ts fragment
 * const name = claimNestedName(context, { destinationPath, name: 'ShipTo' })
 *
 * new JavaNestedType({ context, destinationPath, declaration: new JavaRecord({ name, components }) })
 * ```
 */
export const claimNestedName = (
  context: GenerateContextType,
  { destinationPath, name, hidden }: ClaimNestedNameArgs
): string => toJavaFile(context, destinationPath).nestedNames.claim(name, hidden)
