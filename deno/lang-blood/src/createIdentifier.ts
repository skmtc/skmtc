import { BloodIdentifier } from '@/src/BloodIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link BloodEntityType}
 * derives from it, so the type and the guard cannot differ.
 */
const bloodEntityTypes = ['struct', 'enum', 'service', 'fn', 'impl'] as const

/**
 * The kinds of declaration that generated Blood has:
 *
 * - `'struct'`: `pub struct Cake { … }`
 * - `'enum'`: `pub enum Flavor { … }`
 * - `'service'`: `pub service CakesApi { … }`
 * - `'fn'`: a function of a service, `fn get_cake(cake_id: str) -> Cake`
 * - `'impl'`: a trait for a type that another file declares,
 *   `impl http.ParamValue for Flavor { … }`. Its `typeName` is the type.
 *
 * Blood has no alias of a type. A second name of a type is a struct with
 * one field.
 */
export type BloodEntityType = (typeof bloodEntityTypes)[number]

const bloodEntityTypeSet: ReadonlySet<string> = new Set(bloodEntityTypes)

/** Whether an opaque `type` string is one that Blood output has. */
export const isBloodEntityType = (type: string): type is BloodEntityType =>
  bloodEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link BloodEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Blood renderer.
 */
export const toBloodEntityType = (type: string): BloodEntityType => {
  if (!isBloodEntityType(type)) {
    throw new Error(`Unknown Blood entity type: ${type}`)
  }

  return type
}

/** A struct identifier: `pub struct Cake `. */
export const createStruct = (name: string): BloodIdentifier =>
  new BloodIdentifier({ name, type: 'struct' })

/** An enum identifier: `pub enum Flavor `. */
export const createEnum = (name: string): BloodIdentifier =>
  new BloodIdentifier({ name, type: 'enum' })

/** A service identifier: `pub service CakesApi `. */
export const createService = (name: string): BloodIdentifier =>
  new BloodIdentifier({ name, type: 'service' })

/** A function identifier: `fn get_cake`. */
export const createFunction = (name: string): BloodIdentifier =>
  new BloodIdentifier({ name, type: 'fn' })

/** An implementation of the trait `name` for a type: `impl http.ParamValue for Flavor `. */
export const createImpl = (name: string, typeName: string): BloodIdentifier =>
  new BloodIdentifier({ name, typeName, type: 'impl' })
