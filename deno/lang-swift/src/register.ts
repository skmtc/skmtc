import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase, GeneratedValue, Stringable } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { SwiftFile } from '@/src/SwiftFile.ts'
import { SwiftImport, type SwiftImportArg } from '@/src/SwiftImport.ts'
import { SwiftDefinition } from '@/src/SwiftDefinition.ts'
import type { SwiftIdentifier } from '@/src/SwiftIdentifier.ts'

/**
 * What a Swift generator can register in a file.
 *
 * There is no `reExports` field: Swift has no re-export that a generator
 * writes.
 */
export type SwiftRegisterArgs = {
  /**
   * The modules that the file imports: `['Foundation']`. The producer
   * that writes a name of a module registers its import.
   */
  imports?: SwiftImportArg[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above the imports. It replaces the line
   * that says the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Swift's register function, behind
 * {@link import('@/src/SwiftSnippet.ts').SwiftSnippet}'s `register` and the
 * projection base.
 *
 * It makes the {@link SwiftFile} on the first write, changes the concise
 * imports into {@link SwiftImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: SwiftRegisterArgs & { destinationPath: string }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(new SwiftFile({ path: normalizeWorkspacePath(args.destinationPath) }))

  if (!(file instanceof SwiftFile)) {
    throw new Error(
      `Cannot register Swift content into '${file.path}': another language made the file`
    )
  }

  context.register({
    // An export path has more than one spelling, and the engine registers the normalized one.
    imports: (args.imports ?? []).map(
      module =>
        new SwiftImport({ module: hasWorkspaceAnchor(module) ? normalizeWorkspacePath(module) : module })
    ),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/** Arguments for {@link defineAndRegister}. */
export type SwiftDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: SwiftIdentifier
  value: Value
  destinationPath: string
}

/**
 * Makes a {@link SwiftDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Call
 * {@link import('@/src/findInlineType.ts').findInlineType} or
 * `context.findDefinition` before it where one definition must serve many
 * callers.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: SwiftDefineAndRegisterArgs<Value>
): SwiftDefinition<Value> => {
  const definition = new SwiftDefinition({ context, identifier, value })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
