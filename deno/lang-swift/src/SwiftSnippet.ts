import type { Lang } from '@skmtc/core/Lang'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { swift } from '@/src/SwiftLang.ts'
import {
  register,
  defineAndRegister,
  type SwiftRegisterArgs,
  type SwiftDefineAndRegisterArgs
} from '@/src/register.ts'
import type { SwiftDefinition } from '@/src/SwiftDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every Swift snippet, and the place where the Swift language
 * enters a generator: a class that extends it writes Swift.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection base of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class SwiftSnippet extends SnippetBase {
  static lang: Lang = swift

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: SwiftRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link SwiftDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: SwiftDefineAndRegisterArgs<Value>
  ): SwiftDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
