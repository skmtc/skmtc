import { toParamsProjectionBase } from '@skmtc/core/toParamsProjectionBase'
import type {
  ParamsProjectionBaseClass,
  ParamsProjectionBaseConfig,
  ParamsProjectionConstructorArgs,
  ParamsProjectionInstance
} from '@skmtc/core/toParamsProjectionBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import type { TsProjectionRegister } from '@/src/TsProjectionRegister.ts'
import { TsSnippet } from '@/src/TsSnippet.ts'
import { register, type TsRegisterArgs } from '@/src/register.ts'
import type { TsIdentifierType } from '@/src/TsIdentifier.ts'

/** What a projection with params gets from its TypeScript base class, on `this`. */
export interface TsParamsProjectionInstance<Params = undefined>
  extends ParamsProjectionInstance<Params>, TsProjectionRegister {}

/**
 * The class that {@link toTsParamsProjectionBase} returns: core's statics,
 * and a constructor that gives a {@link TsParamsProjectionInstance}.
 */
export interface TsParamsProjectionBaseClass<Params = undefined>
  extends Omit<ParamsProjectionBaseClass<Params, TsIdentifierType>, 'prototype'> {
  new (args: ParamsProjectionConstructorArgs<Params>): TsParamsProjectionInstance<Params>
  prototype: TsParamsProjectionInstance<Params>
}

/**
 * Builds the base class of a TypeScript projection with no subject: one
 * definition that its params name.
 *
 * It is core's `toParamsProjectionBase` on {@link TsSnippet}, with the
 * `register` and `registerInto` of a projection.
 */
export const toTsParamsProjectionBase = <Params = undefined>(
  config: ParamsProjectionBaseConfig<Params, TsIdentifierType>
): TsParamsProjectionBaseClass<Params> => {
  return class extends toParamsProjectionBase(TsSnippet, config) {
    register(args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
