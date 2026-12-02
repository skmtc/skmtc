import type { Stringable } from "@skmtc/core/Stringable";

/** Constructor arguments for {@link GoPointer}. */
export type GoPointerArgs = {
  type: Stringable;
  /** Whether the type is written as a pointer. */
  pointer: boolean;
};

/**
 * A type, or a pointer to it: `string`, `*string`.
 *
 * A value that can be absent is a pointer in Go, because the zero value
 * of a type (`0`, `""`, `false`) is a value of its own. A slice, a map and
 * an interface can be `nil` already, and are not written as pointers.
 */
export class GoPointer {
  type: Stringable;
  pointer: boolean;

  constructor({ type, pointer }: GoPointerArgs) {
    this.type = type;
    this.pointer = pointer;
  }

  toString(): string {
    return this.pointer ? `*${this.type}` : `${this.type}`;
  }
}
