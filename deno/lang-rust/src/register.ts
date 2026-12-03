import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { RsFile } from '@/src/RsFile.ts'
import { RsImport } from '@/src/RsImport.ts'
import { RsModule, type RsModuleArgs } from '@/src/RsModule.ts'
import { RsDefinition } from '@/src/RsDefinition.ts'
import type { RsIdentifier } from '@/src/RsIdentifier.ts'
import { isRootModuleFile, toModuleFilePath } from '@/src/toModuleName.ts'

/**
 * What a Rust generator can register in a file.
 */
export type RsRegisterArgs = {
  /**
   * The names that the file reads from other modules, by module:
   * `{ serde: ['Serialize', 'Deserialize'], 'std::collections': ['HashMap'] }`.
   * Rust warns about a name that a file imports and does not read, so the
   * producer that writes the name registers its import.
   */
  imports?: Record<string, string[]>
  /**
   * The modules that the file declares, with the names that it makes
   * public from each: `[{ path: '@/order.rs', names: ['Order'] }]`. They
   * go into the `mod.rs` of a folder.
   */
  modules?: RsModuleArgs[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file. It replaces the line that says the file
   * is generated. The last value that is not `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Rust's register function, behind {@link import('@/src/RsSnippet.ts').RsSnippet}'s
 * `register` and the projection bases.
 *
 * It makes the {@link RsFile} on the first write, changes the concise
 * imports and modules into {@link RsImport} and {@link RsModule} objects,
 * and passes them to the engine. It throws when the file exists and
 * another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: RsRegisterArgs & { destinationPath: string }
): void => {
  const file = toRsFile(context, args.destinationPath)

  context.register({
    imports: Object.entries(args.imports ?? {}).map(
      ([module, names]) =>
        // An export path has more than one spelling, and the engine registers the normalized one.
        new RsImport({
          module: hasWorkspaceAnchor(module) ? normalizeWorkspacePath(module) : module,
          names
        })
    ),
    reExports: (args.modules ?? []).map(
      ({ path, names }) => new RsModule({ path: normalizeWorkspacePath(path), names })
    ),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/**
 * The {@link RsFile} at `destinationPath`. It makes the file on the first
 * call.
 *
 * @throws {Error} When the file exists and another language made it
 */
export const toRsFile = (context: GenerateContextType, destinationPath: string): RsFile => {
  const file =
    context.getFile(destinationPath) ??
    context.addFile(new RsFile({ path: normalizeWorkspacePath(destinationPath) }))

  if (!(file instanceof RsFile)) {
    throw new Error(
      `Cannot register Rust content into '${file.path}': another language made the file`
    )
  }

  return file
}

/**
 * Declares the module that the file at `path` is, in the `mod.rs` of its
 * folder, with the names that the folder makes public from it. Rust
 * compiles a file only when another file declares it.
 *
 * The folder is a module too, so its `mod.rs` is declared in the `mod.rs`
 * of the folder above, and so on up to the root of the generated files.
 * The project declares the root itself, with one `mod` line.
 */
export const registerModule = (
  context: GenerateContextType,
  { path, names }: RsModuleArgs
): void => {
  const destinationPath = toModuleFilePath(normalizeWorkspacePath(path))

  register(context, { modules: [{ path, names }], destinationPath })

  if (!isRootModuleFile(destinationPath)) {
    registerModule(context, { path: destinationPath, names: [] })
  }
}

/** Arguments for {@link defineAndRegister}. */
export type RsDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: RsIdentifier
  value: Value
  destinationPath: string
}

/**
 * Makes a {@link RsDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Call
 * `context.findDefinition` before it where one definition must serve many
 * callers. For the type of an inline schema, call
 * {@link import('@/src/defineInlineType.ts').defineInlineType}.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: RsDefineAndRegisterArgs<Value>
): RsDefinition<Value> => {
  const definition = new RsDefinition({ context, identifier, value })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
