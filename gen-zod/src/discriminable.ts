import { toModelRef } from '@skmtc/core'
import type { GenerateContextType, OasRef, OasSchema, OasUnion } from '@skmtc/core'
import { ZodProjection } from "./ZodProjection.ts";

type IsZodDiscriminableArgs = {
  context: GenerateContextType;
  union: OasUnion;
  destinationPath: string;
};

/**
 * Whether the union renders `z.discriminatedUnion`. zod 4 throws, at the
 * first parse or when the module loads, unless the discriminator alone picks
 * each member (`OasUnion.isDiscriminable`). This clone refuses three more
 * cases that come from how it renders a member:
 *
 * - an object with `additionalProperties` renders `z.object(...).and(z.record(...))`,
 *   an intersection, which zod cannot discriminate;
 * - a `readOnly` discriminator is left out of the object, as every
 *   `readOnly` property is;
 * - a member zod 4 does not type as an option, as stock gen-zod's
 *   `isTypedAsOption` refuses: a reference inside a cycle (one back to a
 *   pending model, or any other), or one to a model that renders `z.lazy`
 *   as a whole. Its type then runs through a model typed `z.ZodType<T>`,
 *   which has no discriminator in its type, and `deno check` fails (TS2345).
 *
 * Otherwise the union renders as a plain `z.union`, which accepts the same
 * values and only reports a mismatch less precisely.
 */
export const isZodDiscriminable = ({ context, union, destinationPath }: IsZodDiscriminableArgs): boolean => {
  const key = union.discriminator?.propertyName;

  return key !== undefined && union.isDiscriminable() &&
    union.members.every((member) => rendersObjectWithKey(context, member, key, destinationPath));
};

/** Whether a member renders a plain `z.object(...)` that has `key`, followed through references. */
const rendersObjectWithKey = (
  context: GenerateContextType,
  member: OasSchema | OasRef<"schema">,
  key: string,
  destinationPath: string,
): boolean => {
  if (member.isRef()) {
    // The member's ZodRef makes this same call; it is memoized.
    const modelRef = toModelRef({ context, ref: member, destinationPath, projection: ZodProjection, variant: "main" });
    const lazyModel = !modelRef.suspended && modelRef.definition.value.lazy;

    return !(modelRef.suspended || modelRef.inCycle || lazyModel) &&
      rendersObjectWithKey(context, member.resolveOnce(), key, destinationPath);
  }

  const property = member.type === "object" ? member.properties?.[key] : undefined;

  return member.type === "object" && !member.additionalProperties && property !== undefined &&
    !property.isReadOnly();
};
