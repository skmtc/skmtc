import { toParamsProjectionBase } from '@skmtc/core/toParamsProjectionBase'
import type {
  ParamsProjectionBaseClass,
  ParamsProjectionBaseConfig,
  ParamsProjectionConstructorArgs,
  ParamsProjectionInstance
} from '@skmtc/core/toParamsProjectionBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { KtSnippet } from './KtSnippet.ts'
import { register, type KtRegisterArgs } from './register.ts'
import type { KtIdentifierType } from './KtIdentifier.ts'
import type { KtProjectionRegister } from './KtProjectionRegister.ts'

/** What a projection with params gets from its Kotlin base class, on `this`. */
export interface KtParamsProjectionInstance<Params = undefined>
  extends ParamsProjectionInstance<Params>, KtProjectionRegister {}

/**
 * The class that {@link toKtParamsProjectionBase} returns: core's statics,
 * and a constructor that gives a {@link KtParamsProjectionInstance}.
 */
export interface KtParamsProjectionBaseClass<Params = undefined>
  extends Omit<ParamsProjectionBaseClass<Params, KtIdentifierType>, 'prototype'> {
  new (args: ParamsProjectionConstructorArgs<Params>): KtParamsProjectionInstance<Params>
  prototype: KtParamsProjectionInstance<Params>
}

/**
 * Builds the base class of a Kotlin projection with no subject: one
 * definition that its params name.
 *
 * It is core's `toParamsProjectionBase` on {@link KtSnippet}, with the
 * `register` and `registerInto` of a projection.
 */
export const toKtParamsProjectionBase = <Params = undefined>(
  config: ParamsProjectionBaseConfig<Params, KtIdentifierType>
): KtParamsProjectionBaseClass<Params> => {
  return class extends toParamsProjectionBase(KtSnippet, config) {
    register(args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
