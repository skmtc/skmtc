// No own-path export in core: toOasOperationIndexBase, matchDefinitions,
// FindDefinitionsQuery, OasOperationIndexBaseConfig.
import { matchDefinitions, toOasOperationIndexBase } from '@skmtc/core'
import type { FindDefinitionsQuery, OasOperationIndexBaseConfig } from '@skmtc/core'
import type { DefinitionBase, IdentifierBase } from '@skmtc/core/dsl'
import { CsSnippet } from '@/src/CsSnippet.ts'
import { type CsRegisterArgs, register } from '@/src/register.ts'
import { type CsIdentifierType, isCsIdentifier } from '@/src/CsIdentifier.ts'

/** A class Index holds methods, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isCsIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is C#'s to set. It distributes over
 * the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * Builds the base class of a C# Index: a class that gets one method for
 * each operation.
 *
 * C# declares a method inside its class. So the Index renders its members
 * in its body: give `definitions` to a
 * {@link import('@/src/CsClassValue.ts').CsClassValue} in the constructor.
 * That array grows while the engine generates, and the class reads it
 * when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link CsSnippet}, with C#'s
 * rule for what the class holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toCsOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, CsIdentifierType>>
) => {
  return class extends toOasOperationIndexBase(CsSnippet, {
    ...config,
    accepts: acceptsMember
  }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isCsIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: CsRegisterArgs): void {
      register(this.context, {
        ...args,
        destinationPath: this.settings.exportPath
      })
    }

    registerInto(destinationPath: string, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
