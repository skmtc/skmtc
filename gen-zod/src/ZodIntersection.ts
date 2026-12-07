import { TsSnippet } from "@skmtc/lang-typescript";
import type { GenerateContextType, GeneratorKey, Modifiers, OasIntersection, TypeSystemValue } from '@skmtc/core'
import { toZodValue } from "./Zod.ts";
import { applyModifiers } from "./applyModifiers.ts";
import { isDeferred } from "./deferred.ts";

type ZodIntersectionArgs = {
  context: GenerateContextType;
  destinationPath: string;
  schema: OasIntersection;
  members?: OasIntersection["members"];
  modifiers: Modifiers;
  generatorKey: GeneratorKey;
};

/**
 * An `allOf` that core keeps as an intersection (`parse.intersections`): its
 * members joined with `.and(...)`. As stock gen-zod renders it; a member
 * inside a cycle defers it (`isDeferred`).
 */
export class ZodIntersection extends TsSnippet {
  type = "intersection" as const;
  members: TypeSystemValue[];
  modifiers: Modifiers;
  /** See `isDeferred`. */
  deferred: boolean;

  constructor({ context, generatorKey, destinationPath, members, modifiers, schema }: ZodIntersectionArgs) {
    super({ context, generatorKey, stackTrail: schema.stackTrail.clone() });

    this.members = (members ?? schema.members).map((member) => {
      return toZodValue({ destinationPath, schema: member, required: true, context });
    });

    this.modifiers = modifiers;
    this.deferred = this.members.some(isDeferred);

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    // No member at all allows any value.
    const [first = "z.unknown()", ...rest] = this.members;
    const members = rest.reduce<string>((left, right) => `${left}.and(${right})`, `${first}`);

    return applyModifiers(members, this.modifiers);
  }
}
