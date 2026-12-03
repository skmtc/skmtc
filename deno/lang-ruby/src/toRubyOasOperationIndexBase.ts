import { matchDefinitions, type FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import {
  toOasOperationIndexBase,
  type OasOperationIndexBaseConfig
} from '@skmtc/core/toOasOperationIndexBase'
import { RubySnippet } from '@/src/RubySnippet.ts'
import { register, type RubyRegisterArgs } from '@/src/register.ts'
import { isRubyIdentifier, type RubyIdentifierType } from '@/src/RubyIdentifier.ts'

/** A class and a module hold methods, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isRubyIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is Ruby's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * Builds the base class of a Ruby Index: a class or a module that gets
 * one method for each operation.
 *
 * Ruby declares a method inside its class. So the Index renders the body
 * of the class: give `definitions` to a
 * {@link import('@/src/RubyBody.ts').RubyBody} in the constructor. That
 * array grows while the engine generates, and the body reads it when it
 * renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link RubySnippet}, with
 * Ruby's rule for what a class holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toRubyOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, RubyIdentifierType>>
) => {
  return class extends toOasOperationIndexBase(RubySnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isRubyIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
