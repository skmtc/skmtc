import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from "./applyModifiers.ts";
import { type GenerateContextType, type GeneratorKey, List, type Maybe, type Modifiers, type OasInteger } from '@skmtc/core'
import { ZodConstraint } from "./ZodConstraints.ts";

type ZodIntegerArgs = {
  context: GenerateContextType;
  schema: OasInteger;
  modifiers: Modifiers;
  destinationPath: string;
  generatorKey: GeneratorKey;
};

export class ZodInteger extends TsSnippet {
  type = "integer" as const;
  modifiers: Modifiers;
  format: Maybe<"int32" | "int64">;
  enums: Maybe<number[] | (number | null)[]>;
  constraints: List<Maybe<ZodConstraint>>;
  constructor(
    { context, schema, modifiers, destinationPath, generatorKey }:
      ZodIntegerArgs,
  ) {
    super({ context, generatorKey, stackTrail: schema.stackTrail.clone() });

    this.format = schema.format;
    this.enums = schema.enums;
    this.modifiers = modifiers;

    const minimum = schema.minimum.map((value) =>
      new ZodConstraint({ context, name: schema.exclusiveMinimum ? "gt" : "gte", value })
    );
    const maximum = schema.maximum.map((value) =>
      new ZodConstraint({ context, name: schema.exclusiveMaximum ? "lt" : "lte", value })
    );
    const multipleOf = schema.multipleOf.map((value) =>
      new ZodConstraint({ context, name: "multipleOf", value })
    );

    this.constraints = new List([minimum, maximum, multipleOf], "");

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const literals = this.enums.map((enums) =>
      enums.length === 1
        ? `z.literal(${enums[0]})`
        : `z.union([${enums.map((e) => `z.literal(${e})`).join(", ")}])`
    );

    return applyModifiers(literals.valueOr(`z.number().int()${this.constraints}`), this.modifiers);
  }
}
