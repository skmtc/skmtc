// No own-path export in core for OasOperationProjectionBaseConfig.
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { toOasOperationProjectionBase } from '@skmtc/core/dsl'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { register, type SwiftRegisterArgs } from '@/src/register.ts'
import type { SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'

/**
 * Builds the base class of a Swift operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link SwiftSnippet},
 * with two register methods that take Swift's {@link SwiftRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toSwiftOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, SwiftIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(SwiftSnippet, config) {
    register(args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
