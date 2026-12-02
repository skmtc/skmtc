import type { Stringable } from "@skmtc/core/Stringable";
import { GoList } from "@/src/GoList.ts";

/** Constructor arguments for {@link GoMethodSet}. */
export type GoMethodSetArgs = {
  /** The type that the new type is made from: `service`, or a struct. */
  underlying: Stringable;
  /** The methods of the type: the `definitions` of its Index. */
  methods: Stringable[];
};

/**
 * What a type with methods renders after its name: the type it is made
 * from, and then each method as a declaration of its own.
 *
 * ```go
 * service
 *
 * func (s *PetsService) GetAPIPets(…) … { … }
 *
 * func (s *PetsService) CreateAPIPets(…) … { … }
 * ```
 *
 * It is the value of a `type` definition that is an Index. It reads
 * `methods` when it renders, so give it the array of the Index itself: the
 * methods arrive after the constructor.
 */
export class GoMethodSet {
  underlying: Stringable;
  methods: Stringable[];

  constructor({ underlying, methods }: GoMethodSetArgs) {
    this.underlying = underlying;
    this.methods = methods;
  }

  toString(): string {
    return `${GoList.toParagraphs([this.underlying, ...this.methods])}`;
  }
}
