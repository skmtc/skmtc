import { RsIdentifier } from '@/src/RsIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link RsEntityType} derives
 * from it, so the type and the {@link isRsEntityType} guard cannot differ.
 */
const rsEntityTypes = ['struct', 'enum', 'type', 'const', 'fn', 'asyncFn', 'impl'] as const

/**
 * The kinds of declaration that Rust output has:
 *
 * - `'struct'`: `pub struct Pet { … }`
 * - `'enum'`: `pub enum Status { … }`
 * - `'type'`: an alias, `pub type Tags = Vec<String>;`. It is a second
 *   name of one type.
 * - `'const'`: `pub const LIMIT: u32 = 100;`. Its `typeName` is the type
 *   of the constant.
 * - `'fn'`: `pub fn list_pets(…) -> … { … }`
 * - `'asyncFn'`: `pub async fn list_pets(…) -> … { … }`, a function that
 *   a caller awaits
 * - `'impl'`: `impl client::Client { … }`, the methods of a type that
 *   another file declares. Its `typeName` is the type. The block has no
 *   name of its own in Rust, so its `name` is only what the engine keeps
 *   the definition under.
 *
 * The kind does not change an import: `use` names an item of any kind.
 */
export type RsEntityType = (typeof rsEntityTypes)[number]

const rsEntityTypeSet: ReadonlySet<string> = new Set(rsEntityTypes)

/** Whether an opaque `type` string is one that Rust output has. */
export const isRsEntityType = (type: string): type is RsEntityType => rsEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link RsEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Rust renderer.
 */
export const toRsEntityType = (type: string): RsEntityType => {
  if (!isRsEntityType(type)) {
    throw new Error(`Unknown Rust entity type: ${type}`)
  }

  return type
}

/** A struct identifier: `pub struct Pet `. */
export const createStruct = (name: string): RsIdentifier =>
  new RsIdentifier({ name, type: 'struct' })

/** An enum identifier: `pub enum Status `. */
export const createEnum = (name: string): RsIdentifier => new RsIdentifier({ name, type: 'enum' })

/** An alias identifier: `pub type Tags = `. */
export const createAlias = (name: string): RsIdentifier => new RsIdentifier({ name, type: 'type' })

/** Arguments for {@link createConst}. */
export type CreateConstArgs = {
  /** The type of the constant, as the head writes it: `u32`, `&str`. */
  typeName: string
}

/** A constant identifier: `pub const LIMIT: u32 = `. */
export const createConst = (name: string, { typeName }: CreateConstArgs): RsIdentifier =>
  new RsIdentifier({ name, typeName, type: 'const' })

/** A function identifier: `pub fn list_pets`. */
export const createFunction = (name: string): RsIdentifier =>
  new RsIdentifier({ name, type: 'fn' })

/** An async function identifier: `pub async fn list_pets`. */
export const createAsyncFunction = (name: string): RsIdentifier =>
  new RsIdentifier({ name, type: 'asyncFn' })

/** Arguments for {@link createImpl}. */
export type CreateImplArgs = {
  /** The type that gets the methods, as the head writes it: `Client`, `client::Client`. */
  typeName: string
}

/** The identifier of a block of methods: `impl client::Client `. */
export const createImpl = (name: string, { typeName }: CreateImplArgs): RsIdentifier =>
  new RsIdentifier({ name, typeName, type: 'impl' })
