/**
 * The names that the definitions of a run have, by the scope in which a name
 * is one definition: a file, or a package. Internal: `mod.ts` does not list
 * this file.
 */

/** How a user fixes a name that two models have, for the message of the warning and of the error. */
export const DUPLICATE_NAME_FIX =
  "To choose the names, give one of the two another name: with the generator's enrichment for a name, if it has one, or in `toIdentifierName` of a clone of the generator. `settings.generate.deduplicate` in skmtc.config.json is `increment` (the default: the second gets a counter) or `none` (the second fails)."

type ClaimArgs = {
  /** Where the name must be the only one: the path of a file, or of a folder. */
  scope: string
  /** The name the claimant asks for. */
  name: string
  /** What asks: the generator key of a definition. */
  claimant: string
}

/** The name a claimant has in a scope. */
export type NameClaim = {
  name: string
  /** The claimant that has the name asked for. Only on the claim that gave `name` its counter. */
  heldBy?: string
}

type ToFreeClaimArgs = {
  names: Map<string, string>
  name: string
  claimant: string
  counter: number
}

/** `name`, then `name2`, `name3` and so on: the first that no other claimant has. */
const toFreeClaim = ({ names, name, claimant, counter }: ToFreeClaimArgs): NameClaim => {
  const candidate = counter === 1 ? name : `${name}${counter}`
  const owner = names.get(candidate)

  if (owner === claimant) {
    return { name: candidate }
  }

  if (owner !== undefined) {
    return toFreeClaim({ names, name, claimant, counter: counter + 1 })
  }

  names.set(candidate, claimant)

  return counter === 1 ? { name: candidate } : { name: candidate, heldBy: names.get(name) }
}

/**
 * Gives each claimant one name in a scope. The first claimant of a name has
 * it. A later one gets the name with a counter, and gets that same name each
 * time it asks.
 */
export class NameClaims {
  /** By scope: the claimant of each name in it. */
  #byScope = new Map<string, Map<string, string>>()

  claim({ scope, name, claimant }: ClaimArgs): NameClaim {
    const names = this.#byScope.get(scope) ?? new Map<string, string>()

    this.#byScope.set(scope, names)

    return toFreeClaim({ names, name, claimant, counter: 1 })
  }

  /** Lets the names of `scope` go: nothing claims a name in it again. */
  release(scope: string): void {
    this.#byScope.delete(scope)
  }
}
