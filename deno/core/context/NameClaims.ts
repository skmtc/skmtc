/**
 * The names that the definitions of a run have, by the scope in which a name
 * is one definition: a file, or a package. Internal: `mod.ts` does not list
 * this file.
 */

/** How a user fixes a name that two definitions have, for the message of the warning and of the error. */
export const DUPLICATE_NAME_FIX =
  "To choose the names, give one of the two another name: with the generator's enrichment for a name, if it has one, or in `toIdentifierName` of a clone of the generator. `settings.generate.deduplicate` in skmtc.config.json is `increment` (the default: the second definition gets a counter) or `none` (the second definition fails)."

/** The claimant of each definition that a generator names itself: an inline schema. */
export const INLINE_CLAIMANT = 'an inline definition'

/** The scope of the files that hold one declaration each: `Lang.oneDeclarationPerFile`. */
export const FILE_SCOPE = 'the files of one declaration'

/** One thing that only one claimant can have: a name in a scope. */
export type NameSlot = {
  /** Where the name must be the only one: the path of a file, or of a folder. */
  scope: string
  name: string
}

/** A name that a claimant can get, with each slot that the name needs. */
export type NameCandidate = {
  name: string
  slots: NameSlot[]
}

type ClaimArgs<Candidate extends NameCandidate> = {
  /** What asks: the generator key of a definition. */
  claimant: string
  /** The candidate for a counter: `1` is the name the claimant asks for, `2` is that name with `2`. */
  toCandidate: (counter: number) => Candidate
}

type TakeArgs = {
  claimant: string
  candidate: NameCandidate
}

/** The name a claimant has. */
export type NameClaim<Candidate extends NameCandidate> = {
  candidate: Candidate
  /** `1` for the name the claimant asked for. */
  counter: number
  /** The slot that another claimant has, and that claimant. Only on the claim that gave the name its counter. */
  clash?: { slot: NameSlot; heldBy: string }
}

/**
 * Gives each claimant one name. The first claimant of a slot has it. A later
 * one gets the name with a counter, and gets that same name each time it
 * asks.
 */
export class NameClaims {
  /** By scope: the claimant of each name in it. */
  #byScope = new Map<string, Map<string, string>>()

  claim<Candidate extends NameCandidate>(args: ClaimArgs<Candidate>): NameClaim<Candidate> {
    const first = args.toCandidate(1)
    const clash = this.#findClash({ claimant: args.claimant, candidate: first })

    if (clash === undefined) {
      this.#hold({ claimant: args.claimant, candidate: first })

      return { candidate: first, counter: 1 }
    }

    return this.#claimCounter(args, 2, clash)
  }

  /** The first candidate from `counter` up that no other claimant has. */
  #claimCounter<Candidate extends NameCandidate>(
    args: ClaimArgs<Candidate>,
    counter: number,
    clash: NameClaim<Candidate>['clash']
  ): NameClaim<Candidate> {
    const candidate = args.toCandidate(counter)

    if (this.#findClash({ claimant: args.claimant, candidate }) !== undefined) {
      return this.#claimCounter(args, counter + 1, clash)
    }

    // The claimant that has the candidate already knows of the clash.
    const isNew = candidate.slots.some(slot => this.#toOwner(slot) === undefined)

    this.#hold({ claimant: args.claimant, candidate })

    return isNew ? { candidate, counter, clash } : { candidate, counter }
  }

  /**
   * Gives `claimant` the candidate when no other claimant has a slot of it,
   * and says whether it did. Definitions that are known together each take
   * their name this way first, so that a counter does not get a name that
   * one of them asks for.
   */
  take({ claimant, candidate }: TakeArgs): boolean {
    if (this.#findClash({ claimant, candidate }) !== undefined) {
      return false
    }

    this.#hold({ claimant, candidate })

    return true
  }

  #findClash({ claimant, candidate }: TakeArgs): { slot: NameSlot; heldBy: string } | undefined {
    return candidate.slots
      .map(slot => ({ slot, heldBy: this.#toOwner(slot) }))
      .find((held): held is { slot: NameSlot; heldBy: string } =>
        held.heldBy !== undefined && held.heldBy !== claimant
      )
  }

  #hold({ claimant, candidate }: TakeArgs): void {
    candidate.slots.forEach(({ scope, name }) => this.#toNames(scope).set(name, claimant))
  }

  #toOwner({ scope, name }: NameSlot): string | undefined {
    return this.#byScope.get(scope)?.get(name)
  }

  #toNames(scope: string): Map<string, string> {
    const names = this.#byScope.get(scope) ?? new Map<string, string>()

    this.#byScope.set(scope, names)

    return names
  }

  /** Lets the names of `scope` go: nothing claims a name in it again. */
  release(scope: string): void {
    this.#byScope.delete(scope)
  }
}
