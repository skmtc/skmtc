import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { toIndexBase } from '@skmtc/core/toIndexBase'
import type {
  IndexBaseClass,
  IndexBaseConfig,
  IndexConstructorArgs,
  IndexInstance
} from '@skmtc/core/toIndexBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { RubySnippet } from '@/src/RubySnippet.ts'
import { register, type RubyRegisterArgs } from '@/src/register.ts'
import { isRubyIdentifier, type RubyIdentifierType } from '@/src/RubyIdentifier.ts'
import type { RubyProjectionRegister } from '@/src/RubyProjectionRegister.ts'

/** What an Index gets from its Ruby base class, on `this`. */
export interface RubyIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, RubyProjectionRegister {}

/**
 * The class that {@link toRubyIndexBase} returns: core's statics, and a
 * constructor that gives a {@link RubyIndexInstance}.
 */
export interface RubyIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, RubyIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): RubyIndexInstance<Member, Params>
  prototype: RubyIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Ruby Index: a definition that holds other
 * definitions, such as a class with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link RubySnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toRubyIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, RubyIdentifierType>
): RubyIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, RubyIdentifierType>(RubySnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isRubyIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
