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
import type { TsProjectionRegister } from '@/src/TsProjectionRegister.ts'
import { TsSnippet } from '@/src/TsSnippet.ts'
import { register, type TsRegisterArgs } from '@/src/register.ts'
import { TsIdentifier, type TsIdentifierType } from '@/src/TsIdentifier.ts'

/** What an Index gets from its TypeScript base class, on `this`. */
export interface TsIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, TsProjectionRegister {}

/**
 * The class that {@link toTsIndexBase} returns: core's statics, and a
 * constructor that gives a {@link TsIndexInstance}.
 */
export interface TsIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, TsIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): TsIndexInstance<Member, Params>
  prototype: TsIndexInstance<Member, Params>
}

/**
 * Builds the base class of a TypeScript Index: a definition that holds
 * other definitions, each under its identifier.
 *
 * It is core's `toIndexBase` on {@link TsSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toTsIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, TsIdentifierType>
): TsIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, TsIdentifierType>(TsSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        identifier instanceof TsIdentifier ? identifier.type : undefined
      )
    }

    register(args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
