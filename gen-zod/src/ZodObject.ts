import { isEmpty } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CustomValue, GenerateContextType, GeneratorKey, Modifiers, OasObject, OasRef, OasSchema, TypeSystemObjectProperties, TypeSystemRecord, TypeSystemValue } from '@skmtc/core'
import { toZodValue } from "./Zod.ts";
import { applyModifiers } from "./applyModifiers.ts";
import { isDeferred } from "./deferred.ts";
import { ZodUnknown } from "./ZodUnknown.ts";

type ZodObjectProps = {
  context: GenerateContextType;
  destinationPath: string;
  objectSchema: OasObject;
  modifiers: Modifiers;
  generatorKey: GeneratorKey;
};

export class ZodObject extends TsSnippet {
  type = "object" as const;
  recordProperties: TypeSystemRecord | null;
  objectProperties: TypeSystemObjectProperties | null;
  modifiers: Modifiers;
  /**
   * See `isDeferred`. A property defers its own references as a getter;
   * the record beside the properties has no property to do that, and
   * `.and(z.record(...))` reads the record when the module loads.
   */
  deferred: boolean;

  constructor({
    context,
    generatorKey,
    destinationPath,
    objectSchema,
    modifiers,
  }: ZodObjectProps) {
    super({ context, generatorKey, stackTrail: objectSchema.stackTrail.clone() });

    this.modifiers = modifiers;

    const { properties, required, additionalProperties } = objectSchema;

    const hasProperties = properties && !isEmpty(properties);

    this.recordProperties = additionalProperties
      ? new ZodRecord({
        context,
        generatorKey,
        destinationPath,
        schema: additionalProperties,
      })
      : null;

    const objectProperties = hasProperties
      ? new ZodObjectProperties({
        context,
        generatorKey,
        destinationPath,
        properties,
        required, // 'required' here refers to the object's properties, not object itself,
        modifiers,
      })
      : null;

    this.objectProperties = objectProperties;

    this.deferred = isDeferred(this.recordProperties) ||
      (this.recordProperties !== null &&
        Object.values(objectProperties?.properties ?? {}).some(isDeferred));

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const { objectProperties, recordProperties } = this;

    if (objectProperties && recordProperties) {
      return applyModifiers(
        `${objectProperties}.and(${recordProperties})`,
        this.modifiers,
      );
    }

    return applyModifiers(
      recordProperties?.toString() ?? objectProperties?.toString() ??
        "z.object({})",
      this.modifiers,
    );
  }
}

type ZodObjectPropertiesArgs = {
  modifiers: Modifiers;
  context: GenerateContextType;
  destinationPath: string;
  properties: Record<string, OasSchema | OasRef<"schema"> | CustomValue>;
  required: OasObject["required"];
  generatorKey: GeneratorKey;
};

export class ZodObjectProperties extends TsSnippet {
  properties: Record<string, TypeSystemValue>;
  required: readonly string[];

  constructor({
    context,
    generatorKey,
    destinationPath,
    properties,
    required = [],
  }: ZodObjectPropertiesArgs) {
    super({ context, generatorKey });

    this.required = required;

    this.properties = Object.fromEntries(
      Object.entries(properties)
        // This clone renders request schemas: the CLI checks request values
        // with them and nothing else. A `readOnly` property is never sent, so
        // it is left out, and a required one cannot refuse a correct request.
        // `isReadOnly()` reads it on a reference too (`{ allOf: [{ $ref }],
        // readOnly: true }`), as Forge does.
        .filter(([, property]) => !property.isReadOnly())
        .map(([key, property]) => {
        const value = toZodValue({
          destinationPath,
          schema: property,
          required: required?.includes(key),
          context,
        });

        return [key, value];
      }),
    );
  }

  override toString(): string {
    return `z.object({${
      Object.entries(this.properties)
        .map(([key, value]) => {
          // Check if key needs quotes
          const needsQuotes = /[^a-zA-Z0-9_$]/.test(key) || /^\d/.test(key);
          const formattedKey = needsQuotes ? `"${key}"` : key;
          // zod 4 reads a getter's schema when it parses, not when the
          // module loads, and infers the object's type through it.
          return isDeferred(value)
            ? `get ${formattedKey}() { return ${value} }`
            : `${formattedKey}: ${value}`;
        })
        .join(", ")
    }})`;
  }
}

type ZodRecordArgs = {
  context: GenerateContextType;
  destinationPath: string;
  schema: true | OasSchema | OasRef<"schema">;
  generatorKey: GeneratorKey;
};

class ZodRecord extends TsSnippet {
  value: TypeSystemValue | "true";
  /** See `isDeferred`. */
  deferred: boolean;

  constructor(
    { context, generatorKey, destinationPath, schema }: ZodRecordArgs,
  ) {
    super({ context, generatorKey });

    if (schema === true || isEmpty(schema)) {
      this.value = new ZodUnknown({ context, destinationPath, generatorKey });
    } else {
      this.value = toZodValue({
        destinationPath,
        schema,
        required: true,
        context,
      });
    }

    this.deferred = isDeferred(this.value);
  }

  override toString(): string {
    return `z.record(z.string(), ${this.value})`;
  }
}
