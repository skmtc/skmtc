import { CsIdentifier } from '@/src/CsIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link CsEntityType} derives
 * from it, so the type and the {@link isCsEntityType} guard cannot differ.
 */
const csEntityTypes = ['record', 'enum', 'class', 'interface', 'method'] as const

/**
 * The kinds of declaration that C# output has:
 *
 * - `'record'`: `public sealed record Pet { … }`. A type that is
 *   its data: two records with the same values are equal.
 * - `'enum'`: `public enum PetStatus { … }`
 * - `'class'`: `public sealed partial class PetsService(ApiClient client) { … }`
 * - `'interface'`: `public partial interface IPetsClient { … }`
 * - `'method'`: `public Task<Pet> GetPetAsync(…) { … }`. A member of a
 *   class, which an Index holds.
 *
 * C# has no kind for a second name of a type: `using PetId = string;` is
 * a name in one file, or in one project, and the compiled assembly does
 * not have it. A generator writes the type itself at each use.
 *
 * The kind does not change an import: C# imports a namespace, and never a
 * name.
 */
export type CsEntityType = (typeof csEntityTypes)[number]

const csEntityTypeSet: ReadonlySet<string> = new Set(csEntityTypes)

/** Whether an opaque `type` string is one that C# output has. */
export const isCsEntityType = (type: string): type is CsEntityType => csEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link CsEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the C# renderer.
 */
export const toCsEntityType = (type: string): CsEntityType => {
  if (!isCsEntityType(type)) {
    throw new Error(`Unknown C# entity type: ${type}`)
  }

  return type
}

/** A record identifier: `public sealed record Pet`. */
export const createRecord = (name: string): CsIdentifier =>
  new CsIdentifier({ name, type: 'record' })

/** An enum identifier: `public enum PetStatus`. */
export const createEnum = (name: string): CsIdentifier => new CsIdentifier({ name, type: 'enum' })

/** A class identifier: `public sealed partial class PetsService`. */
export const createClass = (name: string): CsIdentifier => new CsIdentifier({ name, type: 'class' })

/** An interface identifier: `public partial interface IPetsClient`. */
export const createInterface = (name: string): CsIdentifier =>
  new CsIdentifier({ name, type: 'interface' })

/**
 * A method identifier: `public Task<Pet> GetPetAsync`. `returnType` is a
 * return type that is known as text. A definition whose value has a
 * `returnType` writes that one.
 */
export const createMethod = (name: string, returnType?: string): CsIdentifier =>
  new CsIdentifier({ name, type: 'method', typeName: returnType })
