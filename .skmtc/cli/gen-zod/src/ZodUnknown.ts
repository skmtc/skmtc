import type { GenerateContextType, GeneratorKey, Modifiers, OasRef, OasSchema } from '@skmtc/core'
import { TsSnippet } from "@skmtc/lang-typescript";
import { applyModifiers } from "./applyModifiers.ts";

type ConstructorArgs = {
  context: GenerateContextType;
  destinationPath: string;
  generatorKey: GeneratorKey;
  /**
   * The originating schema node — for fine-grained attribution. Optional:
   * `ZodUnknown` is also built internally (e.g. a record's unknown value)
   * with no originating node, in which case the pointer is inherited.
   */
  schema?: OasSchema | OasRef<"schema">;
  /**
   * Whether the value is required or nullable at its site. Left out when
   * `ZodUnknown` is built internally, with no site of its own.
   */
  modifiers?: Modifiers;
};

export class ZodUnknown extends TsSnippet {
  type = "unknown" as const;
  modifiers: Modifiers | undefined;

  constructor({ context, destinationPath, generatorKey, schema, modifiers }: ConstructorArgs) {
    super({ context, generatorKey, stackTrail: schema?.stackTrail.clone() });

    this.modifiers = modifiers;

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    // zod 4 refuses a missing key whose value is `z.unknown()` ("expected
    // nonoptional"), so an optional one needs `.optional()` as any other.
    return this.modifiers === undefined ? `z.unknown()` : applyModifiers(`z.unknown()`, this.modifiers);
  }
}
