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
import { CsSnippet } from '@/src/CsSnippet.ts'
import { register, type CsRegisterArgs } from '@/src/register.ts'
import { isCsIdentifier, type CsIdentifierType } from '@/src/CsIdentifier.ts'
import type { CsProjectionRegister } from '@/src/CsProjectionRegister.ts'

/** What an Index gets from its C# base class, on `this`. */
export interface CsIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, CsProjectionRegister {}

/**
 * The class that {@link toCsIndexBase} returns: core's statics, and a
 * constructor that gives a {@link CsIndexInstance}.
 */
export interface CsIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, CsIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): CsIndexInstance<Member, Params>
  prototype: CsIndexInstance<Member, Params>
}

/**
 * Builds the base class of a C# Index: a definition that holds other
 * definitions, such as a class with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link CsSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toCsIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, CsIdentifierType>
): CsIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, CsIdentifierType>(CsSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isCsIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
