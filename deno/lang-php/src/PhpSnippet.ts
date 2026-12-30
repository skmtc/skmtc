import type { Lang } from '@skmtc/core/Lang'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { php } from '@/src/PhpLang.ts'
import {
  defineAndRegister,
  type PhpDefineAndRegisterArgs,
  type PhpRegisterArgs,
  register,
} from '@/src/register.ts'
import type { PhpDefinition } from '@/src/PhpDefinition.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * The base of every PHP snippet, and the place where the PHP language
 * enters a generator: a class that extends it writes PHP.
 *
 * The engine reads the static `lang` from the projection class before it
 * builds anything. Every class built on this base inherits it, the
 * projection bases of this package included.
 *
 * A snippet has no file of its own, so `register` and `defineAndRegister`
 * always take a `destinationPath`.
 */
export class PhpSnippet extends SnippetBase {
  static lang: Lang = php

  /** Registers imports and definitions into the file at `destinationPath`. */
  register(args: PhpRegisterArgs & { destinationPath: WorkspacePath }): void {
    register(this.context, args)
  }

  /** Makes a {@link PhpDefinition} from `value` and registers it at `destinationPath`. */
  defineAndRegister<Value extends GeneratedValue>(
    args: PhpDefineAndRegisterArgs<Value>,
  ): PhpDefinition<Value> {
    return defineAndRegister(this.context, args)
  }
}
