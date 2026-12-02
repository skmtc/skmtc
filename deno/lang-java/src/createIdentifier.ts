import { JavaIdentifier } from '@/src/JavaIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link JavaEntityType}
 * derives from it, so the type and the {@link isJavaEntityType} guard
 * cannot differ.
 */
const javaEntityTypes = ['record', 'enum', 'class', 'interface', 'method'] as const

/**
 * The kinds of declaration that Java output has:
 *
 * - `'record'`: `public record Order(String id) {}`. Data with a
 *   constructor, an accessor for each component, `equals`, `hashCode`
 *   and `toString`.
 * - `'enum'`: `public enum OrderStatus { PENDING, SHIPPED }`
 * - `'class'`: `public class Client { … }`
 * - `'interface'`: `public interface PetsService { … }`
 * - `'method'`: `public Pet getPet(Long petId) { … }`, a member of a
 *   class. The value of its definition gives the return type.
 *
 * Java has no alias: a second name of a type is a type of its own.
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

/** A record identifier: `public record Order`. */
export const createRecord = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'record' })

/** An enum identifier: `public enum OrderStatus `. */
export const createEnum = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'enum' })

/** A class identifier: `public class Client `. */
export const createClass = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'class' })

/** An interface identifier: `public interface PetsService `. */
export const createInterface = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'interface' })

/** A method identifier: `public Pet getPet`, with the return type that its definition adds. */
export const createMethod = (name: string): JavaIdentifier =>
  new JavaIdentifier({ name, type: 'method' })
