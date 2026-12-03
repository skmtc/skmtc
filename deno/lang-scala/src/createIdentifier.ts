import { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link ScalaEntityType}
 * derives from it, so the type and the {@link isScalaEntityType} guard
 * cannot differ.
 */
const scalaEntityTypes = ['caseClass', 'enum', 'type', 'class', 'trait', 'def'] as const

/**
 * The kinds of declaration that Scala output has:
 *
 * - `'caseClass'`: `final case class Pet( … )`. A class of values with
 *   fields, which the compiler gives `equals`, `copy` and a constructor.
 * - `'enum'`: `enum PetStatus( … ): …`. A closed list of values.
 * - `'type'`: `type Tags = List[String]`. A second name of one type. It
 *   has the `given` values of that type.
 * - `'class'`: `final class PetsService( … ): …`. A class with members:
 *   the value of an Index.
 * - `'trait'`: `trait Services: …`. Members that a class gets when it
 *   extends the trait.
 * - `'def'`: `def getApiPets( … ): … = …`. A method: a member of a class.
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

/** A class identifier: `final class PetsService`. */
export const createClass = (name: string): ScalaIdentifier =>
  new ScalaIdentifier({ name, type: 'class' })

/** A trait identifier: `trait Services`. */
export const createTrait = (name: string): ScalaIdentifier =>
  new ScalaIdentifier({ name, type: 'trait' })

/** A method identifier: `def getApiPets`. */
export const createDef = (name: string): ScalaIdentifier =>
  new ScalaIdentifier({ name, type: 'def' })
