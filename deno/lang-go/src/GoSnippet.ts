import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Lang } from '@skmtc/core/Lang'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { go } from '@/src/GoLang.ts'
import {
  register,
  defineAndRegister,
  type GoRegisterArgs,
  type GoDefineAndRegisterArgs
} from '@/src/register.ts'
import type { GoDefinition } from '@/src/GoDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Go snippet, and the place where the Go language
 * enters a generator: a class that extends it writes Go.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class GoSnippet extends SnippetBase {
  static lang: Lang = go

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: GoRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link GoDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: GoDefineAndRegisterArgs<Value>
  ): GoDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
