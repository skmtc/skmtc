import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link RubyReceiver}. */
export type RubyReceiverArgs = {
  /** The expression that the method is called on. */
  subject: Stringable
  /** Whether the value of the expression can be `nil`. */
  nilable: boolean
}

/**
 * The receiver of a method call, up to and with its dot: `items.`, or
 * `items&.` for a value that can be `nil`.
 *
 * `&.` is Ruby's safe navigation: on `nil` it calls nothing and gives
 * `nil`. It is the one place that writes the `&`.
 */
export class RubyReceiver {
  subject: Stringable
  nilable: boolean

  constructor({ subject, nilable }: RubyReceiverArgs) {
    this.subject = subject
    this.nilable = nilable
  }

  toString(): string {
    return this.nilable ? `${this.subject}&.` : `${this.subject}.`
  }
}
