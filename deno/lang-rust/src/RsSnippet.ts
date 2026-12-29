import type { Lang } from '@skmtc/core/Lang'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { rust } from '@/src/RsLang.ts'
import {
  register,
  defineAndRegister,
  type RsRegisterArgs,
  type RsDefineAndRegisterArgs
} from '@/src/register.ts'
import type { RsDefinition } from '@/src/RsDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Rust snippet, and the place where the Rust language
 * enters a generator: a class that extends it writes Rust.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class RsSnippet extends SnippetBase {
  static lang: Lang = rust

  /** Registers imports, modules and definitions into the file at `destinationPath`. */
  register(args: RsRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link RsDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: RsDefineAndRegisterArgs<Value>
  ): RsDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
