import { toParamsProjectionBase } from '@skmtc/core/toParamsProjectionBase'
import type {
  ParamsProjectionBaseClass,
  ParamsProjectionBaseConfig,
  ParamsProjectionConstructorArgs,
  ParamsProjectionInstance
} from '@skmtc/core/toParamsProjectionBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, type RsRegisterArgs } from '@/src/register.ts'
import type { RsIdentifierType } from '@/src/RsIdentifier.ts'
import type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'

/** What a projection with params gets from its Rust base class, on `this`. */
export interface RsParamsProjectionInstance<Params = undefined>
  extends ParamsProjectionInstance<Params>, RsProjectionRegister {}

/**
 * The class that {@link toRsParamsProjectionBase} returns: core's statics,
 * and a constructor that gives a {@link RsParamsProjectionInstance}.
 */
export interface RsParamsProjectionBaseClass<Params = undefined>
  extends Omit<ParamsProjectionBaseClass<Params, RsIdentifierType>, 'prototype'> {
  new (args: ParamsProjectionConstructorArgs<Params>): RsParamsProjectionInstance<Params>
  prototype: RsParamsProjectionInstance<Params>
}

/**
 * Builds the base class of a Rust projection with no subject: one
 * definition that its params name.
 *
 * It is core's `toParamsProjectionBase` on {@link RsSnippet}, with the
 * `register` and `registerInto` of a projection.
 */
export const toRsParamsProjectionBase = <Params = undefined>(
  config: ParamsProjectionBaseConfig<Params, RsIdentifierType>
): RsParamsProjectionBaseClass<Params> => {
  return class extends toParamsProjectionBase(RsSnippet, config) {
    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
