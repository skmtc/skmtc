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
import { BloodSnippet } from '@/src/BloodSnippet.ts'
import { register, type BloodRegisterArgs } from '@/src/register.ts'
import { isBloodIdentifier, type BloodIdentifierType } from '@/src/BloodIdentifier.ts'
import type { BloodProjectionRegister } from '@/src/BloodProjectionRegister.ts'

/** What an Index gets from its Blood base class, on `this`. */
export interface BloodIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, BloodProjectionRegister {}

/**
 * The class that {@link toBloodIndexBase} returns: core's statics, and a
 * constructor that gives a {@link BloodIndexInstance}.
 */
export interface BloodIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, BloodIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): BloodIndexInstance<Member, Params>
  prototype: BloodIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Blood Index: a definition that holds other
 * definitions, such as the type of a service with its methods.
 *
 * It is core's `toIndexBase` on {@link BloodSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toBloodIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, BloodIdentifierType>
): BloodIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, BloodIdentifierType>(BloodSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isBloodIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
