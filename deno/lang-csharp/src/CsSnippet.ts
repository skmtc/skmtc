import type { Lang } from '@skmtc/core/Lang'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { csharp } from '@/src/CsLang.ts'
import {
  register,
  defineAndRegister,
  type CsRegisterArgs,
  type CsDefineAndRegisterArgs
} from '@/src/register.ts'
import type { CsDefinition } from '@/src/CsDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every C# snippet, and the place where the C# language
 * enters a generator: a class that extends it writes C#.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class CsSnippet extends SnippetBase {
  static lang: Lang = csharp

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: CsRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link CsDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: CsDefineAndRegisterArgs<Value>
  ): CsDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
