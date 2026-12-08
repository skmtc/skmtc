import type { ContentSettings, GenerateContextType, RefParts, TypeSystemValue } from '@skmtc/core'
import { createVariable } from '@skmtc/lang-typescript'
import { TsProjection } from '@skmtc/gen-typescript'
import { toZodValue } from "./Zod.ts";
import { ZodBase } from "./base.ts";
import { isDeferred } from "./deferred.ts";
import type { EnrichmentSchema } from "./enrichments.ts";

type ConstructorArgs = {
  context: GenerateContextType;
  destinationPath: string;
  ref: RefParts;
  settings: ContentSettings<EnrichmentSchema>;
};

export class ZodProjection extends ZodBase {
  value: TypeSystemValue;
  /** Renders `z.lazy(() => …)`: the value holds a deferred reference with no property on the way. */
  lazy: boolean;
  constructor(
    { context, ref, settings, destinationPath }: ConstructorArgs,
  ) {
    super({ context, ref, settings });

    const schema = context.resolveSchemaRefOnce(ref);

    this.value = toZodValue({
      schema,
      required: true,
      destinationPath,
      context,
    });

    // A reference inside a cycle is deferred by the nearest object property,
    // as a getter (see ZodObject). A union, array or record of the model's
    // own has no property on the way, so the whole model is deferred instead.
    // Its `export const` then refers to its own initializer, which TypeScript
    // cannot type by inference (TS7022 / TS7024): the annotation
    // `z.ZodType<T>` breaks the cycle, as stock gen-zod does.
    //
    // This clone: the type comes from gen-typescript through `insertModel`,
    // which writes it and imports it here. Upstream spells gen-typescript's
    // name itself and relies on both generators writing to one file.
    this.lazy = isDeferred(this.value);

    if (this.lazy) {
      const type = this.insertModel(TsProjection, ref);

      this.settings.identifier.typeName = `z.ZodType<${type.toName()}>`;

      this.register({ imports: { zod: ["z"] } });
    }
  }

  static schemaToValueFn = (...args: Parameters<typeof toZodValue>) => {
    return toZodValue(...args);
  };

  static createIdentifier = createVariable;

  override toString() {
    return this.lazy ? `z.lazy(() => ${this.value})` : `${this.value}`;
  }
}
