import { GoIdentifier } from "@/src/GoIdentifier.ts";

/**
 * Single source of truth for the vocabulary: {@link GoEntityType} derives
 * from it, so the type and the {@link isGoEntityType} guard cannot differ.
 */
const goEntityTypes = ["type", "alias", "func", "method"] as const;

/**
 * The kinds of declaration that Go output has:
 *
 * - `'type'`: a defined type, `type Pet struct { … }` or
 *   `type PetStatus string`. It is a type of its own, with its own
 *   methods and none of the methods of the type it is made from.
 * - `'alias'`: `type Timestamp = time.Time`. It is a second name of one
 *   type, and keeps the methods of that type. Use it where the methods do
 *   the work: `time.Time` and `json.RawMessage` write their own JSON.
 * - `'func'`: `func newServices(…) … { … }`
 * - `'method'`: `func (s *PetsService) GetAPIPets(…) … { … }`. Its
 *   `typeName` is the receiver.
 *
 * The kind does not change an import: Go imports a package, and never a
 * name.
 */
export type GoEntityType = (typeof goEntityTypes)[number];

const goEntityTypeSet: ReadonlySet<string> = new Set(goEntityTypes);

/** Whether an opaque `type` string is one that Go output has. */
export const isGoEntityType = (type: string): type is GoEntityType =>
  goEntityTypeSet.has(type);

/**
 * Narrows the engine's opaque `type: string` to {@link GoEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Go renderer.
 */
export const toGoEntityType = (type: string): GoEntityType => {
  if (!isGoEntityType(type)) {
    throw new Error(`Unknown Go entity type: ${type}`);
  }

  return type;
};

/** A defined type identifier: `type Pet `. */
export const createType = (name: string): GoIdentifier =>
  new GoIdentifier({ name, type: "type" });

/** An alias identifier: `type Timestamp = `. */
export const createAlias = (name: string): GoIdentifier =>
  new GoIdentifier({ name, type: "alias" });

/** A function identifier: `func newServices`. */
export const createFunction = (name: string): GoIdentifier =>
  new GoIdentifier({ name, type: "func" });

/** Arguments for {@link createMethod}. */
export type CreateMethodArgs = {
  /** The type that the method belongs to, as the head writes it: `*PetsService`. */
  receiver: string;
};

/** A method identifier: `func (s *PetsService) GetAPIPets`. */
export const createMethod = (
  name: string,
  { receiver }: CreateMethodArgs,
): GoIdentifier =>
  new GoIdentifier({ name, typeName: receiver, type: "method" });
