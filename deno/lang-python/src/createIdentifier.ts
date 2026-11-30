import { PyIdentifier } from '@/src/PyIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link PyEntityType} derives
 * from it, so the type and the {@link isPyEntityType} guard cannot differ.
 */
const pyEntityTypes = ['class', 'type-alias', 'variable', 'def', 'async-def'] as const

/**
 * The kinds of declaration that Python output has:
 *
 * - `'class'`: `class Name(Base): …`
 * - `'type-alias'`: `type Name = …` (PEP 695, Python 3.12). The value of a
 *   `type` statement is read when it is used, so it can name a definition
 *   that comes later in the file, or itself.
 * - `'variable'`: `name = …`, or `name: T = …` with a `typeName`
 * - `'def'`: `def name(…): …`, at module level or as a member of a class
 * - `'async-def'`: `async def name(…): …`
 *
 * The kind does not change how a definition is imported: every Python
 * import has one form.
 */
export type PyEntityType = (typeof pyEntityTypes)[number]

const pyEntityTypeSet: ReadonlySet<string> = new Set(pyEntityTypes)

/** Whether an opaque `type` string is one that Python output has. */
export const isPyEntityType = (type: string): type is PyEntityType => pyEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link PyEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Python renderer.
 */
export const toPyEntityType = (type: string): PyEntityType => {
  if (!isPyEntityType(type)) {
    throw new Error(`Unknown Python entity type: ${type}`)
  }

  return type
}

/** Options for {@link createVariable}. */
export type CreateVariableArgs = {
  /** The annotation of the variable: `name: T = …`. */
  typeName?: string
}

/** Options for {@link createFunction}. */
export type CreateFunctionArgs = {
  /** Renders `async def`. Defaults to `false`. */
  async?: boolean
}

/** A `class` identifier: `class Pet`. */
export const createClass = (name: string): PyIdentifier => new PyIdentifier({ name, type: 'class' })

/** A `type` alias identifier: `type PetStatus = …`. */
export const createTypeAlias = (name: string): PyIdentifier =>
  new PyIdentifier({ name, type: 'type-alias' })

/** A variable identifier: `name = …`, or `name: T = …` with a `typeName`. */
export const createVariable = (name: string, { typeName }: CreateVariableArgs = {}): PyIdentifier =>
  new PyIdentifier({ name, typeName, type: 'variable' })

/** A function identifier: `def name`, or `async def name` with `async: true`. */
export const createFunction = (name: string, args: CreateFunctionArgs = {}): PyIdentifier =>
  new PyIdentifier({ name, type: args.async === true ? 'async-def' : 'def' })
