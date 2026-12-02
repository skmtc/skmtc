import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import type { JavaIdentifierType } from '@/src/JavaIdentifier.ts'

/**
 * Builds the base class of a Java model projection.
 *
 * It is core's `toModelProjectionBase` on {@link JavaSnippet}, with two
 * register methods that take Java's {@link JavaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toJavaModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, JavaIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(JavaSnippet, config) {
    register(args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
