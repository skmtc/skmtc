import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Lang } from '@skmtc/core/Lang'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { erlang } from '@/src/ErlangLang.ts'
import {
  defineAndRegister,
  type ErlangDefineAndRegisterArgs,
  type ErlangRegisterArgs,
  register,
} from '@/src/register.ts'
import type { ErlangDefinition } from '@/src/ErlangDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Erlang snippet, and the place where the Erlang
 * language enters a generator: a class that extends it writes Erlang.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class ErlangSnippet extends SnippetBase {
  static lang: Lang = erlang

  /** Registers definitions into the file at `destinationPath`. */
  register(args: ErlangRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes an {@link ErlangDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: ErlangDefineAndRegisterArgs<Value>,
  ): ErlangDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
