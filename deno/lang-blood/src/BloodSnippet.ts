import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Lang } from '@skmtc/core/Lang'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { blood } from '@/src/BloodLang.ts'
import {
  register,
  defineAndRegister,
  type BloodRegisterArgs,
  type BloodDefineAndRegisterArgs
} from '@/src/register.ts'
import type { BloodDefinition } from '@/src/BloodDefinition.ts'

/**
 * The base of every Blood snippet, and the place where the Blood language
 * enters a generator: a class that extends it writes Blood.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class BloodSnippet extends SnippetBase {
  static lang: Lang = blood

  /** Registers definitions into the file at `destinationPath`. */
  register(args: BloodRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link BloodDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: BloodDefineAndRegisterArgs<Value>
  ): BloodDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
