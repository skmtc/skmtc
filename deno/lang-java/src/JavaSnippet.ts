import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Lang } from '@skmtc/core/Lang'
import { java } from '@/src/JavaLang.ts'
import {
  register,
  defineAndRegister,
  type JavaRegisterArgs,
  type JavaDefineAndRegisterArgs
} from '@/src/register.ts'
import type { JavaDefinition } from '@/src/JavaDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Java snippet, and the place where the Java language
 * enters a generator: a class that extends it writes Java.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class JavaSnippet extends SnippetBase {
  static lang: Lang = java

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: JavaRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link JavaDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: JavaDefineAndRegisterArgs<Value>
  ): JavaDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
