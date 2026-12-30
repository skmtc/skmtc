import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangString } from '@/src/ErlangString.ts'

/** Constructor arguments for {@link ErlangDoc}. */
export type ErlangDocArgs = {
  /** The text, or a producer of it, or `nothing`. It is read when the documentation renders. */
  text: Maybe<Stringable>
  /** `doc` is above a type or a function. `moduledoc` is for the module. Defaults to `doc`. */
  attribute?: 'doc' | 'moduledoc'
}

/**
 * The documentation of a type, a function or a module, with a line break
 * after it: the `-doc` and `-moduledoc` attributes of OTP 27.
 *
 * ```erlang
 * -doc "An order.".
 * -type t() :: #{…}.
 * ```
 *
 * The shell shows it (`h(order_model, t).`), and so does ExDoc. Text that
 * is `nothing` or empty renders nothing.
 */
export class ErlangDoc {
  text: Maybe<Stringable>
  attribute: 'doc' | 'moduledoc'

  constructor({ text, attribute = 'doc' }: ErlangDocArgs) {
    this.text = text
    this.attribute = attribute
  }

  toString(): string {
    const text = `${this.text}`.trim()

    return text === '' ? '' : `-${this.attribute} ${new ErlangString(text)}.\n`
  }
}
