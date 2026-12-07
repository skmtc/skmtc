import { TsSnippet, List } from '@skmtc/lang-typescript'
import { applyModifiers } from "./applyModifiers.ts";
import { type GenerateContextType, type GeneratorKey, type Maybe, type Modifiers, Nothing, type OasString } from '@skmtc/core'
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
  constraints: List<ZodConstraint[]>;
  modifiers: Modifiers;
  constructor(
    { context, stringSchema, generatorKey, destinationPath, modifiers }:
      ZodStringArgs,
  ) {
    super({ context, generatorKey, stackTrail: stringSchema.stackTrail.clone() });

    this.enums = stringSchema.enums;
    this.format = stringSchema.format;
    this.constraints = new List<ZodConstraint[]>([], {
      skipEmpty: true,
      separator: "",
    });

    if (!Nothing.is(stringSchema.minLength) && stringSchema.minLength > 0) {
      this.constraints.values.push(
        new ZodConstraint({
          context,
          name: "min",
          value: stringSchema.minLength,
        }),
      );
    }

    if (!Nothing.is(stringSchema.maxLength) && stringSchema.maxLength > 0) {
      this.constraints.values.push(
        new ZodConstraint({
          context,
          name: "max",
          value: stringSchema.maxLength,
        }),
      );
    }

    this.modifiers = modifiers;

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const { enums } = this;

    let content: string;
    if (enums && Array.isArray(enums)) {
      content = enums.length === 1
        ? `z.literal("${enums[0]}")`
        : `z.enum([${enums.map((str) => `"${str}"`).join(", ")}])`;
    } else {
      content = `z.string()`;
    }

    return applyModifiers(`${content}${this.constraints}`, this.modifiers);
  }
}
