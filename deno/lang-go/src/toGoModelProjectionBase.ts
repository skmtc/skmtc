import { toModelProjectionBase } from "@skmtc/core/toModelProjectionBase";
import type { ModelProjectionBaseConfig } from "@skmtc/core/toModelProjectionBase";
import { GoSnippet } from "@/src/GoSnippet.ts";
import { type GoRegisterArgs, register } from "@/src/register.ts";
import type { GoIdentifierType } from "@/src/GoIdentifier.ts";

/**
 * Builds the base class of a Go model projection.
 *
 * It is core's `toModelProjectionBase` on {@link GoSnippet}, with two
 * register methods that take Go's {@link GoRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toGoModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: ModelProjectionBaseConfig<
    EnrichmentType,
    GoIdentifierType,
    ProjectionOptions
  >,
) => {
  return class extends toModelProjectionBase(GoSnippet, config) {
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
