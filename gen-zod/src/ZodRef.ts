import { toModelGeneratorKey, toModelRef } from '@skmtc/core'
import { TsSnippet } from "@skmtc/lang-typescript";
import type { GenerateContextType, Modifiers, OasRef, OasSchema, RefParts } from '@skmtc/core'
import { applyModifiers } from "./applyModifiers.ts";
import { ZodProjection } from "./ZodProjection.ts";
import { zodEntry } from "./mod.ts";
type ConstructorProps = {
  context: GenerateContextType;
  destinationPath: string;
  modifiers: Modifiers;
  ref: RefParts;
  /** The originating ref schema node — for fine-grained attribution. */
  schema?: OasSchema | OasRef<"schema">;
};

export class ZodRef extends TsSnippet {
  type = "ref" as const;
  modifiers: Modifiers;
  name: string;
  /**
   * A reference back, or any other reference inside a cycle, which a getter
   * or `z.lazy` above defers (see `isDeferred`). zod reads a plain reference
   * when the module loads, and any model of a cycle can be the first one
   * loaded.
   */
  deferred: boolean;
  /**
   * Whether the model renders `z.lazy(...)` as a whole (`ZodProjection.lazy`).
   * Not known for a reference back, whose model is still being built.
   */
  lazyModel: boolean;
  constructor(
    { context, ref, destinationPath, modifiers, schema }:
      ConstructorProps,
  ) {
    super({
      context,
      generatorKey: toModelGeneratorKey({
        generatorId: zodEntry.id,
        ref,
        variant: "main",
      }),
      stackTrail: schema?.stackTrail.clone(),
    });

    // A reference back to a model whose projection is being constructed
    // comes back `suspended`; any other reference inside a cycle comes back
    // `inCycle`. Both are deferred. `toModelRef` constructs or reuses every
    // other model, and stitches the import, the reference back's included.
    const modelRef = toModelRef({
      context,
      ref,
      destinationPath,
      projection: ZodProjection,
      variant: "main",
    });

    this.name = modelRef.settings.identifier.name;
    this.modifiers = modifiers;
    this.deferred = modelRef.suspended || modelRef.inCycle;
    this.lazyModel = !modelRef.suspended && modelRef.definition.value.lazy;

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    return applyModifiers(this.name, this.modifiers);
  }
}
