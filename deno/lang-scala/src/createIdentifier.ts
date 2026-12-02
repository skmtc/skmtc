import { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link ScalaEntityType}
 * derives from it, so the type and the {@link isScalaEntityType} guard
 * cannot differ.
 */
const scalaEntityTypes = ['caseClass', 'enum', 'type'] as const

/**
 * The kinds of declaration that Scala output has:
 *
 * - `'caseClass'`: `final case class Pet( … )`. A class of values with
 *   fields, which the compiler gives `equals`, `copy` and a constructor.
 * - `'enum'`: `enum PetStatus( … ): …`. A closed list of values.
 * - `'type'`: `type Tags = List[String]`. A second name of one type. It
 *   has the `given` values of that type.
 *
 * The kind does not change an import: Scala imports each of them by name.
 */
export type ScalaEntityType = (typeof scalaEntityTypes)[number]

const scalaEntityTypeSet: ReadonlySet<string> = new Set(scalaEntityTypes)

/** Whether an opaque `type` string is one that Scala output has. */
export const isScalaEntityType = (type: string): type is ScalaEntityType =>
  scalaEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link ScalaEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Scala renderer.
 */
export const toScalaEntityType = (type: string): ScalaEntityType => {
  if (!isScalaEntityType(type)) {
    throw new Error(`Unknown Scala entity type: ${type}`)
  }

  return type
}

/** A case class identifier: `final case class Pet`. */
export const createCaseClass = (name: string): ScalaIdentifier =>
  new ScalaIdentifier({ name, type: 'caseClass' })

/** An enum identifier: `enum PetStatus`. */
export const createEnum = (name: string): ScalaIdentifier =>
  new ScalaIdentifier({ name, type: 'enum' })

/** A type alias identifier: `type Tags = `. */
export const createType = (name: string): ScalaIdentifier =>
  new ScalaIdentifier({ name, type: 'type' })
