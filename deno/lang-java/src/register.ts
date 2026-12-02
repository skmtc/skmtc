import invariant from 'tiny-invariant'
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase, GeneratedValue, Stringable } from '@skmtc/core/dsl'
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
   * `java.lang` (`String`, `Long`) needs no import.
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
 * Java's register function, behind
 * {@link import('@/src/JavaSnippet.ts').JavaSnippet}'s `register` and the
 * projection bases.
 *
 * It makes the {@link JavaFile} on the first write, changes the concise
 * imports into {@link JavaImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: JavaRegisterArgs & { destinationPath: string }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new JavaFile({
        path: normalizeWorkspacePath(args.destinationPath),
        settings: context.settings
      })
    )

  invariant(
    file instanceof JavaFile,
    `Cannot register Java content into '${file.path}': another language made the file`
  )

  context.register({
    imports: (args.imports ?? []).map(name => new JavaImport({ name })),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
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
 * `findInlineType` or `context.findDefinition` before it where one
 * definition must serve many callers.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: JavaDefineAndRegisterArgs<Value>
): JavaDefinition<Value> => {
  const definition = new JavaDefinition({ context, identifier, value })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
