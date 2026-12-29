import type { Lang } from '@skmtc/core/Lang'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { scala } from '@/src/ScalaLang.ts'
import {
  defineAndRegister,
  register,
  type ScalaDefineAndRegisterArgs,
  type ScalaRegisterArgs,
} from '@/src/register.ts'
import type { ScalaDefinition } from '@/src/ScalaDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Scala snippet, and the place where the Scala language
 * enters a generator: a class that extends it writes Scala.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class ScalaSnippet extends SnippetBase {
  static lang: Lang = scala

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: ScalaRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link ScalaDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: ScalaDefineAndRegisterArgs<Value>,
  ): ScalaDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
