// No own-path export in core: OasOperationProjectionBaseConfig.
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { toOasOperationProjectionBase } from '@skmtc/core/dsl'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { register, type PhpRegisterArgs } from '@/src/register.ts'
import type { PhpIdentifierType } from '@/src/PhpIdentifier.ts'

/**
 * Builds the base class of a PHP operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link PhpSnippet}, with
 * two register methods that take PHP's {@link PhpRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPhpOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, PhpIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(PhpSnippet, config) {
    register(args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
