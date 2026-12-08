import { ZodString } from "./ZodString.ts";
import { ZodArray } from "./ZodArray.ts";
import { ZodRef } from "./ZodRef.ts";
import { ZodRefSite } from "./ZodRefSite.ts";
import { ZodObject } from "./ZodObject.ts";
import { ZodUnion } from "./ZodUnion.ts";
import { ZodIntersection } from "./ZodIntersection.ts";
import type { Modifiers, SchemaToValueFn, SchemaType } from '@skmtc/core'
import { ZodNumber } from "./ZodNumber.ts";
import { ZodInteger } from "./ZodInteger.ts";
import { ZodBoolean } from "./ZodBoolean.ts";
import { ZodVoid } from "./ZodVoid.ts";
import { ZodUnknown } from "./ZodUnknown.ts";
import { toGeneratorOnlyKey } from '@skmtc/core'
import { zodEntry } from "./mod.ts";

/**
 * Maps a parsed schema node to its Zod snippet. Fine-grained attribution
 * is captured via each snippet's super call, which snapshots the schema's
 * `stackTrail` (`stackTrail: schema.stackTrail.clone()`) — no
 * router-level wrapper. The originating node is passed to every snippet,
 * including the ones that otherwise receive only decomposed parts
 * (`items` / `members` / `refName`) or nothing (`void` / `unknown`).
 */
export const toZodValue: SchemaToValueFn = ({
  schema: schemaNode,
  destinationPath,
  required,
  context,
}) => {
  // `schemaNode` arrives typed as the generic `Schema` parameter, and TypeScript
  // does not narrow a type parameter by discriminant. Widening it to the
  // `SchemaType` union lets the switch below narrow each case on its own —
  // generator code narrows, it does not assert.
  const schema: SchemaType = schemaNode;

  const modifiers: Modifiers = {
    required,
    // description: 'description' in schema ? schema.description : undefined,
    nullable: "nullable" in schema ? schema.nullable : undefined,
  };

  const generatorKey = toGeneratorOnlyKey({ generatorId: zodEntry.id });

  switch (schema.type) {
    case "custom":
      return schema;
    case "ref": {
      // The parser cannot tell which keywords next to a reference its target
      // takes while the reference is lazy; `resolve()` leaves the others out,
      // and the site is logged here, where it renders.
      const skipped = schema.toSkippedSiblings();

      if (skipped.length > 0) {
        context.logger.warn(
          `The keywords ${skipped.join(", ")} next to the reference to ${schema.$ref} at ${schema.stackTrail} do not fit its target and are left out.`,
        );
      }

      // This clone: keywords next to a reference that change which values it
      // accepts (`{ allOf: [{ $ref: Name }], minLength: 3 }`) render with the
      // model's name, as checks and added properties (see ZodRefSite). The
      // shared model keeps its own values.
      if (schema.hasValueSiblings()) {
        return new ZodRefSite({ context, generatorKey, destinationPath, ref: schema, modifiers });
      }

      return new ZodRef({
        context,
        destinationPath,
        ref: schema,
        modifiers,
        schema,
      });
    }
    case "array":
      return new ZodArray({
        context,
        destinationPath,
        modifiers,
        items: schema.items,
        generatorKey,
        schema,
      });
    case "object":
      return new ZodObject({
        context,
        destinationPath,
        objectSchema: schema,
        modifiers,
        generatorKey,
      });
    case "union":
      return new ZodUnion({
        context,
        destinationPath,
        union: schema,
        modifiers,
        generatorKey,
      });
    case "number":
      return new ZodNumber({
        context,
        modifiers,
        schema,
        destinationPath,
        generatorKey,
      });
    case "integer":
      return new ZodInteger({
        context,
        schema,
        modifiers,
        destinationPath,
        generatorKey,
      });
    case "boolean":
      return new ZodBoolean({
        context,
        modifiers,
        schema,
        destinationPath,
        generatorKey,
      });
    case "void":
      return new ZodVoid({ context, destinationPath, generatorKey });
    case "string":
      return new ZodString({
        context,
        stringSchema: schema,
        modifiers,
        destinationPath,
        generatorKey,
      });
    case "intersection":
      return new ZodIntersection({
        context,
        destinationPath,
        modifiers,
        generatorKey,
        schema,
        // As in stock gen-zod: an object with no properties and no
        // `additionalProperties` key constrains nothing, and is left out.
        members: schema.members.filter(
          (member) =>
            !(
              member.type === "object" &&
              Object.keys(member.properties ?? {}).length === 0 &&
              member.additionalProperties === undefined
            ),
        ),
      });
    case "unknown":
      return new ZodUnknown({ context, destinationPath, generatorKey, schema, modifiers });
    default: {
      // Exhaustiveness check - if SchemaType is properly defined, this should never happen
      const _exhaustive: never = schema;
      throw new Error(`Unhandled schema type: ${_exhaustive}`);
    }
  }
};
