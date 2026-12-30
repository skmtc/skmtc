import type { Lang } from '@skmtc/core/Lang'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { ruby } from '@/src/RubyLang.ts'
import {
  register,
  defineAndRegister,
  type RubyRegisterArgs,
  type RubyDefineAndRegisterArgs
} from '@/src/register.ts'
import type { RubyDefinition } from '@/src/RubyDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Ruby snippet, and the place where the Ruby language
 * enters a generator: a class that extends it writes Ruby.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class RubySnippet extends SnippetBase {
  static lang: Lang = ruby

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: RubyRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link RubyDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: RubyDefineAndRegisterArgs<Value>
  ): RubyDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
