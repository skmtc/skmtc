/**
 * The naming statics of an operation projection class and of an Index class.
 * Internal: `mod.ts` does not list this file.
 */

import { findActiveRun, isNamedOperationProjection } from '@/dsl/activeRun.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import { withDefinitionName } from '@/dsl/withDefinitionName.ts'
import type {
  OasOperationExportPathConfigArgs,
  ToOasOperationExportPathArgs,
  ToOasOperationIdentifierNameArgs
} from '@/dsl/operation/oas/types.ts'

type NamingArgs<EnrichmentType, ProjectionOptions> = {
  /** The name as the config gives it. */
  toConfigName: (args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>) => string
  /** The export path as the config gives it, for the name of the definition in `args.name`. */
  toConfigPath: (args: OasOperationExportPathConfigArgs<EnrichmentType, ProjectionOptions>) => WorkspacePath
}

/** The statics `toIdentifierName` and `toExportPath` of a class. Each reads the class it is called on. */
type NamingStatics<EnrichmentType, ProjectionOptions> = {
  toIdentifierName: (
    this: unknown,
    args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>
  ) => string
  toExportPath: (
    this: unknown,
    args: ToOasOperationExportPathArgs<EnrichmentType, ProjectionOptions>
  ) => WorkspacePath
}

/**
 * The statics `toIdentifierName` and `toExportPath` that the class of an
 * operation projection and the class of an Index have.
 *
 * In a run, `toIdentifierName` is the name the run gave the operation: the
 * config's name, or that name with a counter when another operation has it
 * (`settings.generate.deduplicate`). The static only reads that name. It is
 * the config's name when the run has not named the operation, for the run
 * itself, outside a run, and when the static is called away from its class.
 *
 * `toExportPath` gives the config the name of the definition with the other
 * arguments: the caller's, or else what `toIdentifierName` of the class
 * answers. The name is asked for only when the config reads it.
 */
export const toNamingStatics = <EnrichmentType, ProjectionOptions>({
  toConfigName,
  toConfigPath
}: NamingArgs<EnrichmentType, ProjectionOptions>): NamingStatics<EnrichmentType, ProjectionOptions> => ({
  toIdentifierName(args) {
    const named = isNamedOperationProjection(this)
      ? findActiveRun()?.findOperationName({
        projection: this,
        operation: args.operation,
        variant: args.variant,
        options: args.options
      })
      : undefined

    return named ?? toConfigName(args)
  },
  toExportPath(args) {
    const named = isNamedOperationProjection(this) ? this : undefined

    return toConfigPath(withDefinitionName(args, () => named?.toIdentifierName(args) ?? toConfigName(args)))
  }
})
