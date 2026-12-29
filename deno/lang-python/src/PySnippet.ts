import { SnippetBase, type GeneratedValue, type Lang } from '@skmtc/core'
import { python } from '@/src/PyLang.ts'
import {
  register,
  defineAndRegister,
  type PyRegisterArgs,
  type PyDefineAndRegisterArgs
} from '@/src/register.ts'
import type { PyDefinition } from '@/src/PyDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Python snippet, and the place where the Python
 * language enters a generator: a class that extends it writes Python.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class PySnippet extends SnippetBase {
  static lang: Lang = python

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: PyRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link PyDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: PyDefineAndRegisterArgs<Value>
  ): PyDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
