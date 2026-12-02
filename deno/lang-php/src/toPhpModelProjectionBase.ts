import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { type PhpRegisterArgs, register } from '@/src/register.ts'
import type { PhpIdentifierType } from '@/src/PhpIdentifier.ts'

/**
 * Builds the base class of a PHP model projection.
 *
 * It is core's `toModelProjectionBase` on {@link PhpSnippet}, with two
 * register methods that take PHP's {@link PhpRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPhpModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, PhpIdentifierType, ProjectionOptions>,
) => {
  return class extends toModelProjectionBase(PhpSnippet, config) {
    register(args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
