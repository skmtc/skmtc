import type { ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, type RsRegisterArgs } from '@/src/register.ts'
import type { RsIdentifierType } from '@/src/RsIdentifier.ts'
import { toModuleFilePath } from '@/src/toModuleName.ts'

/**
 * Builds the base class of a Rust model projection.
 *
 * It is core's `toModelProjectionBase` on {@link RsSnippet}, with two
 * register methods that take Rust's {@link RsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 *
 * Rust compiles a file only when another file declares it as a module. So
 * each projection declares the module of its file in the `mod.rs` of the
 * same folder, and makes its name public from there:
 *
 * ```rust
 * pub mod order;
 *
 * pub use order::Order;
 * ```
 */
export const toRsModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, RsIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(RsSnippet, config) {
    constructor(args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>) {
      super(args)

      register(this.context, {
        modules: [{ path: this.settings.exportPath, names: [this.settings.identifier.name] }],
        destinationPath: toModuleFilePath(this.settings.exportPath)
      })
    }

    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
