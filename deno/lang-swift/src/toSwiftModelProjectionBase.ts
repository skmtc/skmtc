// No own-path export in core for ModelProjectionBaseConfig.
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { toModelProjectionBase } from '@skmtc/core/dsl'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { register, type SwiftRegisterArgs } from '@/src/register.ts'
import type { SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'

/**
 * Builds the base class of a Swift model projection.
 *
 * It is core's `toModelProjectionBase` on {@link SwiftSnippet}, with two
 * register methods that take Swift's {@link SwiftRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toSwiftModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, SwiftIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(SwiftSnippet, config) {
    register(args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
