import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from "./applyModifiers.ts";
import { type GenerateContextType, type GeneratorKey, List, type Maybe, type Modifiers, nothing, type OasString } from '@skmtc/core'
import { ZodConstraint } from "./ZodConstraints.ts";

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
    const min = stringSchema.minLength.map((value) =>
      value > 0 ? new ZodConstraint({ context, name: "min", value }) : nothing
    );
    const max = stringSchema.maxLength.map((value) =>
      value > 0 ? new ZodConstraint({ context, name: "max", value }) : nothing
    );

    this.constraints = new List([min, max], "");

    this.modifiers = modifiers;

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const literals = this.enums.map((enums) =>
      enums.length === 1
        ? `z.literal("${enums[0]}")`
        : `z.enum([${enums.map((str) => `"${str}"`).join(", ")}])`
    );

    // `format: binary` is a file: `z.file()` takes a `File`, which the project's gen-typescript types as a `Blob`.
    const value = this.format.valueOr("") === "binary"
      ? "z.file()"
      : `${literals.valueOr("z.string()")}${this.constraints}`;

    return applyModifiers(value, this.modifiers);
  }
}
