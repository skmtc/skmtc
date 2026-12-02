import { PhpIdentifier } from '@/src/PhpIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link PhpEntityType} derives
 * from it, so the type and the {@link isPhpEntityType} guard cannot differ.
 */
const phpEntityTypes = ['class', 'interface', 'enum', 'trait'] as const

/**
 * The kinds of declaration that PHP output has:
 *
 * - `'class'`: `final readonly class Order { … }`. Its `typeName` holds
 *   its modifiers.
 * - `'interface'`: `interface HasId { … }`
 * - `'enum'`: `enum OrderStatus: string { … }`
 * - `'trait'`: `trait ReadsJson { … }`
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

/** A modifier of a class. */
export type PhpClassModifier = 'abstract' | 'final' | 'readonly'

/** Options for {@link createClass}. */
export type CreateClassOptions = {
  /** The modifiers, in the order the head writes them: `['final', 'readonly']`. */
  modifiers?: PhpClassModifier[]
}

/** A class identifier: `final readonly class Order`. */
export const createClass = (
  name: string,
  { modifiers = [] }: CreateClassOptions = {}
): PhpIdentifier => new PhpIdentifier({ name, typeName: modifiers.join(' '), type: 'class' })

/** An interface identifier: `interface HasId`. */
export const createInterface = (name: string): PhpIdentifier =>
  new PhpIdentifier({ name, type: 'interface' })

/** An enum identifier: `enum OrderStatus`. */
export const createEnum = (name: string): PhpIdentifier => new PhpIdentifier({ name, type: 'enum' })

/** A trait identifier: `trait ReadsJson`. */
export const createTrait = (name: string): PhpIdentifier =>
  new PhpIdentifier({ name, type: 'trait' })
