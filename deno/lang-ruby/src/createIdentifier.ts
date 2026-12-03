import { RubyIdentifier } from '@/src/RubyIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link RubyEntityType}
 * derives from it, so the type and the {@link isRubyEntityType} guard
 * cannot differ.
 */
const rubyEntityTypes = ['constant', 'class', 'module', 'method'] as const

/**
 * The kinds of declaration that Ruby output has:
 *
 * - `'constant'`: `Pet = Data.define(:id, :name)`. A constant holds a
 *   value. A class that a call makes (`Data.define`, `Struct.new`) is
 *   such a value.
 * - `'class'`: `class Client` … `end`. Its `typeName` is the class that
 *   it inherits from: `class NotFound < Error`.
 * - `'module'`: `module PetStatus` … `end`.
 * - `'method'`: `def list_pets` … `end`.
 *
 * The first three declare a constant, so their names start with a
 * capital letter.
 */
export type RubyEntityType = (typeof rubyEntityTypes)[number]

const rubyEntityTypeSet: ReadonlySet<string> = new Set(rubyEntityTypes)

/** Whether an opaque `type` string is one that Ruby output has. */
export const isRubyEntityType = (type: string): type is RubyEntityType =>
  rubyEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link RubyEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Ruby renderer.
 */
export const toRubyEntityType = (type: string): RubyEntityType => {
  if (!isRubyEntityType(type)) {
    throw new Error(`Unknown Ruby entity type: ${type}`)
  }

  return type
}

/** A constant identifier: `Pet = `. */
export const createConstant = (name: string): RubyIdentifier =>
  new RubyIdentifier({ name, type: 'constant' })

/** Arguments for {@link createClass}. */
export type CreateClassArgs = {
  /** The class that the new class inherits from, as the head writes it: `StandardError`. */
  superclass?: string
}

/** A class identifier: `class Client`, or `class NotFound < Error`. */
export const createClass = (name: string, { superclass }: CreateClassArgs = {}): RubyIdentifier =>
  new RubyIdentifier({ name, typeName: superclass, type: 'class' })

/** A module identifier: `module PetStatus`. */
export const createModule = (name: string): RubyIdentifier =>
  new RubyIdentifier({ name, type: 'module' })

/** A method identifier: `def list_pets`. */
export const createMethod = (name: string): RubyIdentifier =>
  new RubyIdentifier({ name, type: 'method' })
