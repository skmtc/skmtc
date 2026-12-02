import {
  type OasOperationProjectionBaseConfig,
  toOasOperationProjectionBase,
} from '@skmtc/core/toOasOperationProjectionBase'
import { ErlangSnippet } from '@/src/ErlangSnippet.ts'
import { type ErlangRegisterArgs, register } from '@/src/register.ts'
import type { ErlangIdentifierType } from '@/src/ErlangIdentifier.ts'

/**
 * Builds the base class of an Erlang operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link ErlangSnippet},
 * with two register methods that take Erlang's {@link ErlangRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toErlangOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, ErlangIdentifierType, ProjectionOptions>,
) => {
  return class extends toOasOperationProjectionBase(ErlangSnippet, config) {
    register(args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
