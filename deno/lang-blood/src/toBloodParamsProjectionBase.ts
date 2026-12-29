import { toParamsProjectionBase } from '@skmtc/core/toParamsProjectionBase'
import type {
  ParamsProjectionBaseClass,
  ParamsProjectionBaseConfig,
  ParamsProjectionConstructorArgs,
  ParamsProjectionInstance
} from '@skmtc/core/toParamsProjectionBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { BloodSnippet } from '@/src/BloodSnippet.ts'
import { register, type BloodRegisterArgs } from '@/src/register.ts'
import type { BloodIdentifierType } from '@/src/BloodIdentifier.ts'
import type { BloodProjectionRegister } from '@/src/BloodProjectionRegister.ts'

/** What a projection with params gets from its Blood base class, on `this`. */
export interface BloodParamsProjectionInstance<Params = undefined>
  extends ParamsProjectionInstance<Params>, BloodProjectionRegister {}

/**
 * The class that {@link toBloodParamsProjectionBase} returns: core's statics,
 * and a constructor that gives a {@link BloodParamsProjectionInstance}.
 */
export interface BloodParamsProjectionBaseClass<Params = undefined>
  extends Omit<ParamsProjectionBaseClass<Params, BloodIdentifierType>, 'prototype'> {
  new (args: ParamsProjectionConstructorArgs<Params>): BloodParamsProjectionInstance<Params>
  prototype: BloodParamsProjectionInstance<Params>
}

/**
 * Builds the base class of a Blood projection with no subject: one
 * definition that its params name.
 *
 * It is core's `toParamsProjectionBase` on {@link BloodSnippet}, with the
 * `register` and `registerInto` of a projection.
 */
export const toBloodParamsProjectionBase = <Params = undefined>(
  config: ParamsProjectionBaseConfig<Params, BloodIdentifierType>
): BloodParamsProjectionBaseClass<Params> => {
  return class extends toParamsProjectionBase(BloodSnippet, config) {
    register(args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
