import type { Stringable } from '@skmtc/core/dsl'
import { JavaBlock } from '@/src/JavaBlock.ts'
import type { JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaClassBody}. */
export type JavaClassBodyArgs = {
  /** What the class declares first: its fields and its constructor. */
  members: JavaListItem<Stringable>[]
  /** The methods of the class: the `definitions` of its Index. */
  methods: Stringable[]
}

/**
 * What a class renders after its head (`public class PetsService `): its
 * members and then its methods, in braces.
 *
 * ```java
 * {
 *   private final ApiClient client;
 *
 *   public PetsService(ApiClient client) {
 *     this.client = client;
 *   }
 *
 *   public Pet getApiPetsPetId(Long petId) { … }
 * }
 * ```
 *
 * It is the value of a `class` definition that is an Index. It reads
 * `methods` when it renders, so give it the array of the Index itself:
 * the methods arrive after the constructor.
 */
export class JavaClassBody {
  members: JavaListItem<Stringable>[]
  methods: Stringable[]

  constructor({ members, methods }: JavaClassBodyArgs) {
    this.members = members
    this.methods = methods
  }

  toString(): string {
    return `${new JavaBlock([...this.members, ...this.methods])}`
  }
}
