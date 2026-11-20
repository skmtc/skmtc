import { List } from '@skmtc/core'
import type { GenerateContextType, GeneratorKey, Maybe, Modifiers, OasNumber } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from "./applyModifiers.ts";
import { ZodConstraint } from "./ZodConstraints.ts";
import { withoutNull } from "./withoutNull.ts";
import { match } from "ts-pattern";

type ZodNumberArgs = {
  context: GenerateContextType;
  modifiers: Modifiers;
  schema: OasNumber;
  destinationPath: string;
  generatorKey: GeneratorKey;
};

export class ZodNumber extends TsSnippet {
  type = "number" as const;
  modifiers: Modifiers;
  enums: Maybe<number[] | (number | null)[]>;
  constraints: List<ZodConstraint>;
  constructor(
    { context, modifiers, schema, destinationPath, generatorKey }:
      ZodNumberArgs,
  ) {
    super({ context, generatorKey, stackTrail: schema.stackTrail.clone() });

    this.modifiers = modifiers;
    this.enums = schema.enums;
    // `exclusiveMinimum` and `exclusiveMaximum` are `false` unless the schema sets them.
    this.constraints = new List([
      ZodConstraint.from({ context, name: schema.exclusiveMinimum ? "gt" : "gte", value: schema.minimum }),
      ZodConstraint.from({ context, name: schema.exclusiveMaximum ? "lt" : "lte", value: schema.maximum }),
      ZodConstraint.from({ context, name: "multipleOf", value: schema.multipleOf }),
    ], "");

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const { enums } = this;

    let content: string;

    if (Array.isArray(enums)) {
      const members = withoutNull(enums);
      content = match(members.length)
        .with(0, () => "z.never()")
        .with(1, () => `z.literal(${members[0]})`)
        .otherwise(() => `z.union([${members.map((e) => `z.literal(${e})`).join(", ")}])`);
      return applyModifiers(content, this.modifiers);
    } else {
      content = `z.number()`;
      return applyModifiers(`${content}${this.constraints}`, this.modifiers);
    }
  }
}
