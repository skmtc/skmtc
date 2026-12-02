import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import type { JavaIdentifierType } from '@/src/JavaIdentifier.ts'

/**
 * Builds the base class of a Java operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link JavaSnippet},
 * with two register methods that take Java's {@link JavaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file
 *   of the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toJavaOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, JavaIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(JavaSnippet, config) {
    register(args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
