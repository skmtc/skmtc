import { SwiftIdentifier } from '@/src/SwiftIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link SwiftEntityType}
 * derives from it, so the type and the {@link isSwiftEntityType} guard
 * cannot differ.
 */
const swiftEntityTypes = ['struct', 'enum', 'class', 'protocol', 'typealias', 'func'] as const

/**
 * The kinds of declaration that Swift output has:
 *
 * - `'struct'`: `struct Pet: Codable { … }`, a value with stored
 *   properties.
 * - `'enum'`: `enum PetStatus: String { … }`, one of a list of cases. A
 *   case can hold a value, so an enum is also a value that is one of
 *   several types.
 * - `'class'`: `final class PetsClient { … }`, a reference with state.
 * - `'protocol'`: `protocol Transport { … }`.
 * - `'typealias'`: `typealias Tags = [String]`, a second name of one
 *   type.
 * - `'func'`: `func listPets(…) async throws -> [Pet] { … }`.
 *
 * The kind does not change an import: Swift imports a module, and never a
 * name.
 */
export type SwiftEntityType = (typeof swiftEntityTypes)[number]

const swiftEntityTypeSet: ReadonlySet<string> = new Set(swiftEntityTypes)

/** Whether an opaque `type` string is one that Swift output has. */
export const isSwiftEntityType = (type: string): type is SwiftEntityType =>
  swiftEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link SwiftEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Swift renderer.
 */
export const toSwiftEntityType = (type: string): SwiftEntityType => {
  if (!isSwiftEntityType(type)) {
    throw new Error(`Unknown Swift entity type: ${type}`)
  }

  return type
}

/** A struct identifier: `public struct Pet`. */
export const createStruct = (name: string): SwiftIdentifier =>
  new SwiftIdentifier({ name, type: 'struct' })

/** An enum identifier: `public enum PetStatus`. */
export const createEnum = (name: string): SwiftIdentifier =>
  new SwiftIdentifier({ name, type: 'enum' })

/** A class identifier: `public final class PetsClient`. */
export const createClass = (name: string): SwiftIdentifier =>
  new SwiftIdentifier({ name, type: 'class' })

/** A protocol identifier: `public protocol Transport`. */
export const createProtocol = (name: string): SwiftIdentifier =>
  new SwiftIdentifier({ name, type: 'protocol' })

/** A type alias identifier: `public typealias Tags = `. */
export const createTypealias = (name: string): SwiftIdentifier =>
  new SwiftIdentifier({ name, type: 'typealias' })

/** A function identifier: `public func listPets`. */
export const createFunction = (name: string): SwiftIdentifier =>
  new SwiftIdentifier({ name, type: 'func' })
