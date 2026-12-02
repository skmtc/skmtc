import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { toModelProjectionBase } from '@skmtc/core/dsl'
import { ErlangSnippet } from '@/src/ErlangSnippet.ts'
import { register, type ErlangRegisterArgs } from '@/src/register.ts'
import type { ErlangIdentifierType } from '@/src/ErlangIdentifier.ts'

/**
 * Builds the base class of an Erlang model projection.
 *
 * It is core's `toModelProjectionBase` on {@link ErlangSnippet}, with two
 * register methods that take Erlang's {@link ErlangRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toErlangModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, ErlangIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(ErlangSnippet, config) {
    register(args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
