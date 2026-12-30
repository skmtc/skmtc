import type { Brand } from '@/types/Brand.ts'

/**
 * The path of a file of the run, in its one spelling. A projection's
 * `toExportPath` makes one, with the {@link ToWorkspacePath} that the engine
 * passes to it. The engine keys files by it, and each function that writes
 * to a file or finds one takes it.
 */
export type WorkspacePath = Brand<string, 'WorkspacePath'>

/** Options for {@link ToWorkspacePath}. */
export type ToWorkspacePathOptions = {
  /**
   * `false` for a file whose name is fixed, such as Rust's `mod.rs`: the
   * path then gets no suffix of generated files
   * (`settings.generatedSuffix`). The default is `true`.
   */
  suffix?: boolean
}

/**
 * Makes the {@link WorkspacePath} of a path that a projection's
 * `toExportPath` writes. The engine passes it to `toExportPath` and to
 * nothing else, so a path of a file comes only from a projection.
 *
 * It normalizes the path, adds the suffix of generated files before the
 * extension, and gives the spelling that the run keeps for a path that
 * differs from another only in case.
 */
export type ToWorkspacePath = (path: string, options?: ToWorkspacePathOptions) => WorkspacePath
