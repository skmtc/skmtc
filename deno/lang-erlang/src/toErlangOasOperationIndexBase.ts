import { matchDefinitions, toOasOperationIndexBase } from '@skmtc/core'
import type { FindDefinitionsQuery, OasOperationIndexBaseConfig } from '@skmtc/core'
import type { DefinitionBase, IdentifierBase } from '@skmtc/core/dsl'
import { ErlangSnippet } from '@/src/ErlangSnippet.ts'
import { register, type ErlangRegisterArgs } from '@/src/register.ts'
import { isErlangIdentifier, type ErlangIdentifierType } from '@/src/ErlangIdentifier.ts'

/** A module of functions holds functions, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isErlangIdentifier(identifier) && identifier.type === 'function'

/**
 * The config with no `accepts`, which is Erlang's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * Builds the base class of an Erlang Index: a module that gets one
 * function for each operation.
 *
 * The Index is a `module` definition, and each member is a `function`
 * definition. A module lists its functions in an `-export` attribute above
 * the first of them, so the Index renders that list and then the
 * functions: give `definitions` to an
 * {@link import('@/src/ErlangModule.ts').ErlangModule} in the constructor.
 * That array grows while the engine generates, and the module reads it
 * when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link ErlangSnippet}, with
 * Erlang's rule for what such a module holds (functions), a `type` filter
 * on `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toErlangOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, ErlangIdentifierType>>
) => {
  return class extends toOasOperationIndexBase(ErlangSnippet, {
    ...config,
    accepts: acceptsMember
  }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isErlangIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
