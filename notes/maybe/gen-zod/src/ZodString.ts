import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from "./applyModifiers.ts";
import { List, type Maybe } from '@skmtc/core'
import type { GenerateContextType, GeneratorKey, Modifiers, OasString } from '@skmtc/core'
import { ZodConstraint } from "./ZodConstraints.ts";
import { withoutNull } from "./withoutNull.ts";
import { match } from "ts-pattern";

type ZodStringArgs = {
  context: GenerateContextType;
  stringSchema: OasString;
  modifiers: Modifiers;
  destinationPath: string;
  generatorKey: GeneratorKey;
};

export class ZodString extends TsSnippet {
  type = "string" as const;
  format: Maybe<string>;
  enums: Maybe<string[] | (string | null)[]>;
  constraints: List<ZodConstraint>;
  modifiers: Modifiers;
  constructor(
    { context, stringSchema, generatorKey, destinationPath, modifiers }:
      ZodStringArgs,
  ) {
    super({ context, generatorKey, stackTrail: stringSchema.stackTrail.clone() });

    this.enums = stringSchema.enums;
    this.format = stringSchema.format;
    this.constraints = new List([
      ZodConstraint.from({ context, name: "min", value: stringSchema.minLength }),
      ZodConstraint.from({ context, name: "max", value: stringSchema.maxLength }),
    ], "");

    this.modifiers = modifiers;

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const { enums } = this;

    // An enum lists every value it accepts, so the length and pattern
    // checks add nothing, and `z.enum` / `z.literal` have no `.max()` to
    // call. ZodNumber and ZodInteger drop theirs the same way.
    if (Array.isArray(enums)) {
      const members = withoutNull(enums);
      // No member left: no value but `null` passes, and only when nullable.
      const content = match(members.length)
        .with(0, () => "z.never()")
        .with(1, () => `z.literal("${members[0]}")`)
        .otherwise(() => `z.enum([${members.map((str) => `"${str}"`).join(", ")}])`);

      return applyModifiers(content, this.modifiers);
    }

    return applyModifiers(`z.string()${this.constraints}`, this.modifiers);
  }
}
