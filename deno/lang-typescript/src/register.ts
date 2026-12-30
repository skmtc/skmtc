import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core'
import type { DefinitionBase, GenerateContextType, GeneratedValue, Stringable } from '@skmtc/core'
import { TsFile } from './TsFile.ts'
import { TsImport, type ImportNameArg } from './TsImport.ts'
import { TsReExport } from './TsReExport.ts'
import { TsDefinition } from './TsDefinition.ts'
import type { TsIdentifier } from './TsIdentifier.ts'
import type { Maybe } from '@skmtc/core/Nothing'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * TypeScript's concise register vocabulary — the generator-facing form.
 *
 * Owned by this package (F10): each language defines its own concise args
 * type exposing only what the language supports, and the neutral
 * `context.register` only ever sees standardised objects. TypeScript
 * supports `reExports`; a language without them omits the field, so the
 * absence is compile-time.
 */
export type TsRegisterArgs = {
  /**
   * Import statements to include, keyed by module. A key spelled from the
   * workspace root (`@/`, `./`, `/`, or a Windows form) is an export path
   * and is written in its one spelling; any other key (`zod`,
   * `@tanstack/query`, `types/y.ts`) is a module specifier, written as it is.
   */
  imports?: Record<string, ImportNameArg[]>
  /** Re-export statements to include, organized by source module path. */
  reExports?: Record<string, TsIdentifier[]>
  /** Definition objects to include in the destination file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Free-form content for the destination file's neutral `custom` slot
   * ({@link FileBase.custom}) — typically a leading file banner comment (e.g.
   * a codegen header). Forwarded to `context.register`; the last
   * non-`undefined` write wins.
   */
  custom?: Stringable
}

/**
 * TypeScript's register function — the single implementation behind
 * {@link TsSnippet.register} and the projection-base veneers.
 *
 * Converts the concise import form into {@link TsImport} objects, creates
 * the destination {@link TsFile} on first write (caller-side creation — the
 * language is right here), and hands pure data to the neutral
 * `context.register`. No `generatorId`, no `Lang` object: the language is
 * this module.
 */
export const register = (
  context: GenerateContextType,
  args: TsRegisterArgs & { destinationPath: WorkspacePath }
): void => {
  // The file is looked up once, by the path as given; its own `path` is the
  // normalized one, which every step below uses.
  const { path: destinationPath } =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new TsFile({
        path: args.destinationPath,
        settings: context.settings
      })
    )

  // In the imports map a string is either a module specifier (`zod`,
  // `@tanstack/query`, and any bare string) or an export path, which must
  // be spelled from the workspace root (`@/`, `./`, `/`, Windows forms).
  // `hasWorkspaceAnchor` decides which, here and at render
  // (`toImportModule`), so one string is never read two ways.

  // An export path is written in its one spelling, so `@\types\y.ts` and
  // `./types/y.ts` render and merge as `@/types/y.ts`.
  const toModule = (module: string): string =>
    hasWorkspaceAnchor(module) ? normalizeWorkspacePath(module) : module

  // A self-import — a symbol exported from the destination file itself — is
  // already in scope and is never imported.
  const isSelfImport = (module: string): boolean =>
    hasWorkspaceAnchor(module) && normalizeWorkspacePath(module) === destinationPath

  context.register({
    imports: Object.entries(args.imports ?? {})
      .filter(([module]) => !isSelfImport(module))
      .map(([module, names]) => TsImport.fromConcise(toModule(module), names)),
    reExports: Object.entries(args.reExports ?? {})
      .filter(([, identifiers]) => identifiers.length > 0)
      .map(([module, identifiers]) => TsReExport.fromConcise(toModule(module), identifiers)),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath
  })
}

/**
 * Arguments for {@link defineAndRegister}.
 */
export type TsDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: TsIdentifier
  value: Value
  destinationPath: WorkspacePath
  /** JSDoc description rendered above the declaration. */
  description: Maybe<string>
  /** A `//` line comment rendered verbatim above the declaration (see {@link TsDefinition}). */
  leadingComment: Maybe<string>
  noExport?: boolean
}

/**
 * Build a {@link TsDefinition} from `value` and register it at
 * `destinationPath`. The transform-level counterpart of
 * `this.defineAndRegister` — a transform (a closure with no class) imports
 * this directly; the language comes from the import, like everything else.
 *
 * No cache check: each call builds a definition. For one that is made once
 * and found again, use `context.insert` with a projection
 * ({@link import('./toTsParamsProjectionBase.ts').toTsParamsProjectionBase}).
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  {
    identifier,
    value,
    destinationPath,
    description,
    leadingComment,
    noExport
  }: TsDefineAndRegisterArgs<Value>
): TsDefinition<Value> => {
  const definition = new TsDefinition({
    context,
    identifier,
    value,
    description,
    leadingComment,
    noExport
  })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
