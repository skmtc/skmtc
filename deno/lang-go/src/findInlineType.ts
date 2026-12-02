import invariant from "npm:tiny-invariant@1.3.3";
import { SnippetBase } from "@skmtc/core/SnippetBase";
import type { DefinitionBase } from "@skmtc/core/Definition";
import type { GenerateContextType } from "@skmtc/core/generate";
import type { StackTrail } from "@skmtc/core/StackTrail";

/** Arguments for {@link findInlineType}. */
export type FindInlineTypeArgs = {
  /** The name of the type: {@link import('@/src/toInlineTypeName.ts').toInlineTypeName} of `stackTrail`. */
  name: string;
  /** The place of the inline schema in the document. */
  stackTrail: StackTrail;
  /** The file that declares the type. */
  destinationPath: string;
};

/** What a definition was made from, for the message of a name that two schemas share. */
const toSource = (definition: DefinitionBase): string =>
  definition.value instanceof SnippetBase &&
    !definition.value.stackTrail.isEmpty()
    ? `the schema at '${definition.value.stackTrail.toSchemaPointer()}'`
    : "a definition that is not an inline schema";

/**
 * The type that an earlier walk of the same inline schema declared in
 * `destinationPath`, or `undefined` when the file has no definition of
 * that name.
 *
 * `context.findDefinition` compares the name and the file only. Two
 * schemas can give one name (the keys `ship_to` and `shipTo` both give
 * `ShipTo`), and the second one would then get the struct of the first,
 * with the wrong fields. This function compares the places of the two
 * schemas too, and fails the run when they differ.
 *
 * The value of the definition says where its schema is: make it with
 * `stackTrail: objectSchema.stackTrail.clone()`.
 *
 * ```ts fragment
 * findInlineType(context, { name, stackTrail: objectSchema.stackTrail, destinationPath }) ??
 *   this.defineAndRegister({ identifier: createType(name), value: struct, destinationPath })
 * ```
 *
 * @throws {Error} When the definition of that name is the type of another
 *   schema, or is not an inline schema
 */
export const findInlineType = (
  context: GenerateContextType,
  { name, stackTrail, destinationPath }: FindInlineTypeArgs,
): DefinitionBase | undefined => {
  const definition = context.findDefinition({
    name,
    exportPath: destinationPath,
  });

  if (!definition) {
    return undefined;
  }

  const pointer = stackTrail.toSchemaPointer();

  // A schema with no place in the document is the same as no other schema.
  invariant(
    !stackTrail.isEmpty() &&
      definition.value instanceof SnippetBase &&
      definition.value.stackTrail.toSchemaPointer() === pointer,
    `'${destinationPath}' has two schemas for the type '${name}': ${
      toSource(definition)
    }, ` +
      `and the inline schema at '${pointer}'. Their places in the document give the same name. ` +
      `Move one of them to components.schemas under a name of its own: in the document, ` +
      `or with an overlay when the document is not yours. Or clone the generator and change the name.`,
  );

  return definition;
};
