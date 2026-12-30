import { toParamsProjectionBase } from '@skmtc/core/toParamsProjectionBase'
import type {
  ParamsProjectionBaseClass,
  ParamsProjectionBaseConfig,
  ParamsProjectionConstructorArgs,
  ParamsProjectionInstance
} from '@skmtc/core/toParamsProjectionBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { ErlangSnippet } from '@/src/ErlangSnippet.ts'
import { register, type ErlangRegisterArgs } from '@/src/register.ts'
import type { ErlangIdentifierType } from '@/src/ErlangIdentifier.ts'
import type { ErlangProjectionRegister } from '@/src/ErlangProjectionRegister.ts'

/** What a projection with params gets from its Erlang base class, on `this`. */
export interface ErlangParamsProjectionInstance<Params = undefined>
  extends ParamsProjectionInstance<Params>, ErlangProjectionRegister {}

/**
 * The class that {@link toErlangParamsProjectionBase} returns: core's statics,
 * and a constructor that gives a {@link ErlangParamsProjectionInstance}.
 */
export interface ErlangParamsProjectionBaseClass<Params = undefined>
  extends Omit<ParamsProjectionBaseClass<Params, ErlangIdentifierType>, 'prototype'> {
  new (args: ParamsProjectionConstructorArgs<Params>): ErlangParamsProjectionInstance<Params>
  prototype: ErlangParamsProjectionInstance<Params>
}

/**
 * Builds the base class of an Erlang projection with no subject: one
 * definition that its params name.
 *
 * It is core's `toParamsProjectionBase` on {@link ErlangSnippet}, with the
 * `register` and `registerInto` of a projection.
 */
export const toErlangParamsProjectionBase = <Params = undefined>(
  config: ParamsProjectionBaseConfig<Params, ErlangIdentifierType>
): ErlangParamsProjectionBaseClass<Params> => {
  return class extends toParamsProjectionBase(ErlangSnippet, config) {
    register(args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
