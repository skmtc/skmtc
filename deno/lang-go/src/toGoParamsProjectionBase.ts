import { toParamsProjectionBase } from '@skmtc/core/toParamsProjectionBase'
import type {
  ParamsProjectionBaseClass,
  ParamsProjectionBaseConfig,
  ParamsProjectionConstructorArgs,
  ParamsProjectionInstance
} from '@skmtc/core/toParamsProjectionBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { GoSnippet } from '@/src/GoSnippet.ts'
import { register, type GoRegisterArgs } from '@/src/register.ts'
import type { GoIdentifierType } from '@/src/GoIdentifier.ts'
import type { GoProjectionRegister } from '@/src/GoProjectionRegister.ts'

/** What a projection with params gets from its Go base class, on `this`. */
export interface GoParamsProjectionInstance<Params = undefined>
  extends ParamsProjectionInstance<Params>, GoProjectionRegister {}

/**
 * The class that {@link toGoParamsProjectionBase} returns: core's statics,
 * and a constructor that gives a {@link GoParamsProjectionInstance}.
 */
export interface GoParamsProjectionBaseClass<Params = undefined>
  extends Omit<ParamsProjectionBaseClass<Params, GoIdentifierType>, 'prototype'> {
  new (args: ParamsProjectionConstructorArgs<Params>): GoParamsProjectionInstance<Params>
  prototype: GoParamsProjectionInstance<Params>
}

/**
 * Builds the base class of a Go projection with no subject: one
 * definition that its params name.
 *
 * It is core's `toParamsProjectionBase` on {@link GoSnippet}, with the
 * `register` and `registerInto` of a projection.
 */
export const toGoParamsProjectionBase = <Params = undefined>(
  config: ParamsProjectionBaseConfig<Params, GoIdentifierType>
): GoParamsProjectionBaseClass<Params> => {
  return class extends toParamsProjectionBase(GoSnippet, config) {
    register(args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
