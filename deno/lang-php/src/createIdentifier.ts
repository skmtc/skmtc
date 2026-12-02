import { PhpIdentifier } from '@/src/PhpIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link PhpEntityType} derives
 * from it, so the type and the {@link isPhpEntityType} guard cannot differ.
 */
const phpEntityTypes = ['class', 'interface', 'enum', 'trait', 'method'] as const

/**
 * The kinds of declaration that PHP output has:
 *
 * - `'class'`: `final readonly class Order { … }`. Its `typeName` holds
 *   its modifiers.
 * - `'interface'`: `interface HasId { … }`
 * - `'enum'`: `enum OrderStatus: string { … }`
 * - `'trait'`: `trait ReadsJson { … }`
 * - `'method'`: `public function getPet(…): Pet { … }`, a member of a
 *   class. Its `typeName` holds its modifiers.
 *
 * PHP has no declaration that gives a second name to a type. A schema
 * that is an array, a map or a scalar has no declaration of its own: a
 * generator writes its type where it is used.
 *
 * The kind does not change an import: a `use` line names a class, an
 * interface, an enum and a trait in one form.
 */
export type PhpEntityType = (typeof phpEntityTypes)[number]

const phpEntityTypeSet: ReadonlySet<string> = new Set(phpEntityTypes)

/** Whether an opaque `type` string is one that PHP output has. */
export const isPhpEntityType = (type: string): type is PhpEntityType => phpEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link PhpEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the PHP renderer.
 */
export const toPhpEntityType = (type: string): PhpEntityType => {
  if (!isPhpEntityType(type)) {
    throw new Error(`Unknown PHP entity type: ${type}`)
  }

  return type
}

/** The modifiers of a class of values: no class extends it, and no code changes its properties. */
export const FINAL_READONLY = 'final readonly'

/**
 * What `toIdentifierType` returns for a class of values:
 * `final readonly class Order`.
 */
export const finalReadonlyClass: { type: 'class'; typeName: string } = {
  type: 'class',
  typeName: FINAL_READONLY,
}

/** Options for {@link createClass}. */
export type CreateClassOptions = {
  /** The modifiers, as the head writes them: `'final readonly'`. */
  modifiers?: string
}

/** A class identifier: `final readonly class Order`. */
export const createClass = (name: string, { modifiers }: CreateClassOptions = {}): PhpIdentifier =>
  new PhpIdentifier({ name, typeName: modifiers, type: 'class' })

/** An interface identifier: `interface HasId`. */
export const createInterface = (name: string): PhpIdentifier =>
  new PhpIdentifier({ name, type: 'interface' })

/** An enum identifier: `enum OrderStatus`. */
export const createEnum = (name: string): PhpIdentifier => new PhpIdentifier({ name, type: 'enum' })

/** Options for {@link createMethod}. */
export type CreateMethodOptions = {
  /** The modifiers, as the head writes them: `'public'`, `'public static'`. */
  modifiers?: string
}

/** A method identifier: `public function getPet`. It is a member of a class. */
export const createMethod = (
  name: string,
  { modifiers = 'public' }: CreateMethodOptions = {},
): PhpIdentifier => new PhpIdentifier({ name, typeName: modifiers, type: 'method' })

/** A trait identifier: `trait ReadsJson`. */
export const createTrait = (name: string): PhpIdentifier =>
  new PhpIdentifier({ name, type: 'trait' })
