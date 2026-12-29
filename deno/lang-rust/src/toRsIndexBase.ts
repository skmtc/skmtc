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
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, type RsRegisterArgs } from '@/src/register.ts'
import { isRsIdentifier, type RsIdentifierType } from '@/src/RsIdentifier.ts'
import type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'

/** What an Index gets from its Rust base class, on `this`. */
export interface RsIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, RsProjectionRegister {}

/**
 * The class that {@link toRsIndexBase} returns: core's statics, and a
 * constructor that gives a {@link RsIndexInstance}.
 */
export interface RsIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, RsIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): RsIndexInstance<Member, Params>
  prototype: RsIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Rust Index: a definition that holds other
 * definitions, such as an `impl` block or a `mod.rs`.
 *
 * It is core's `toIndexBase` on {@link RsSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toRsIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, RsIdentifierType>
): RsIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, RsIdentifierType>(RsSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isRsIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
