import { JavaIdentifier } from '@/src/JavaIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link JavaEntityType}
 * derives from it, so the type and the {@link isJavaEntityType} guard
 * cannot differ.
 */
const javaEntityTypes = ['type', 'nestedType', 'method'] as const

/**
 * The kinds of declaration that Java output has:
 *
 * - `'type'`: a record, an enum, a class or an interface at the top of a
 *   file: `public record Order(String id) {}` in `Order.java`. Java has
 *   one namespace for the four, so they are one kind.
 * - `'nestedType'`: a type that is declared inside the type of its file:
 *   `Order.ShipTo`.
 * - `'method'`: `public Pet getPet(Long petId) { … }`, a member of a
 *   class.
 *
 * The value of a definition renders the whole declaration, so the kind
 * says only where the declaration goes.
 */
export type JavaEntityType = (typeof javaEntityTypes)[number]

const javaEntityTypeSet: ReadonlySet<string> = new Set(javaEntityTypes)

/** Whether an opaque `type` string is one that Java output has. */
export const isJavaEntityType = (type: string): type is JavaEntityType =>
  javaEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link JavaEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Java renderer.
 */
export const toJavaEntityType = (type: string): JavaEntityType => {
  if (!isJavaEntityType(type)) {
    throw new Error(`Unknown Java entity type: ${type}`)
  }

  return type
}

/** The identifier of a type at the top of a file: `Order` in `Order.java`. */
export const createType = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'type' })

/** The identifier of a type inside the type of its file: `Order.ShipTo`. */
export const createNestedType = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'nestedType' })

/** The identifier of a method of a class. */
export const createMethod = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'method' })
