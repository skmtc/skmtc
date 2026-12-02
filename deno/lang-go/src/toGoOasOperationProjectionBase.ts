import { toOasOperationProjectionBase } from "@skmtc/core/toOasOperationProjectionBase";
import type { OasOperationProjectionBaseConfig } from "@skmtc/core/toOasOperationProjectionBase";
import { GoSnippet } from "@/src/GoSnippet.ts";
import { type GoRegisterArgs, register } from "@/src/register.ts";
import type { GoIdentifierType } from "@/src/GoIdentifier.ts";

/**
 * Builds the base class of a Go operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link GoSnippet}, with
 * two register methods that take Go's {@link GoRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toGoOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: OasOperationProjectionBaseConfig<
    EnrichmentType,
    GoIdentifierType,
    ProjectionOptions
  >,
) => {
  return class extends toOasOperationProjectionBase(GoSnippet, config) {
    register(args: GoRegisterArgs): void {
      register(this.context, {
        ...args,
        destinationPath: this.settings.exportPath,
      });
    }

    registerInto(destinationPath: string, args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath });
    }
  };
};
