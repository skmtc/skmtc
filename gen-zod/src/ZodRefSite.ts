import { isEmpty } from '@skmtc/core'
import { TsSnippet } from "@skmtc/lang-typescript";
import { RefSiteProperties } from "@skmtc/gen-typescript";
import type { GenerateContextType, GeneratorKey, Modifiers, OasRef } from '@skmtc/core'
import { applyModifiers } from "./applyModifiers.ts";
import { ZodObjectProperties } from "./ZodObject.ts";
import { ZodRef } from "./ZodRef.ts";

type ZodRefSiteArgs = {
  context: GenerateContextType;
  destinationPath: string;
  ref: OasRef<"schema">;
  modifiers: Modifiers;
  generatorKey: GeneratorKey;
};

/** One zod check (`z.minLength(3)`): the check's name and its argument. */
type ZodSiteCheck = { name: string; value: number | string };

/** The keywords next to a reference that have no form next to a name yet. */
const UNSUPPORTED = [
  "enums",
  "format",
  "uniqueItems",
  "additionalProperties",
  "minProperties",
  "maxProperties",
] as const;

/**
 * A reference whose keywords change which values it accepts
 * (`{ allOf: [{ $ref: Name }], minLength: 3 }`): the model by name, with
 * the site's keywords as zod checks (`name.check(z.minLength(3))`) and the
 * properties it adds (`owner.and(z.object({email: z.string()}))`). The
 * model's own keywords stay in the model, and both apply, as in `allOf`.
 *
 * As core's `hasValueSiblings` advises, the site refers to the model by
 * name: an inline copy of a model whose property is this site does not end.
 */
export class ZodRefSite extends TsSnippet {
  type = "ref" as const;
  name: string;
  ref: ZodRef;
  checks: ZodSiteCheck[];
  added: ZodObjectProperties | undefined;
  modifiers: Modifiers;
  /** See `isDeferred`. A property the site adds defers its own references as a getter. */
  deferred: boolean;

  constructor({ context, generatorKey, destinationPath, ref, modifiers }: ZodRefSiteArgs) {
    super({ context, generatorKey, stackTrail: ref.stackTrail.clone() });

    // The keywords the target does not take; the router logs them.
    const skipped = ref.toSkippedSiblings();
    const unsupported = UNSUPPORTED.filter((keyword) => ref[keyword] !== undefined && !skipped.includes(keyword));

    if (unsupported.length > 0) {
      throw new Error(
        `The keywords ${unsupported.join(", ")} next to the reference to ${ref.$ref} at ${ref.stackTrail} change its values, and this generator has no form for them next to a name yet.`,
      );
    }

    this.ref = new ZodRef({ context, destinationPath, ref, modifiers: { required: true }, schema: ref });
    this.name = this.ref.name;

    const checks: [string, string, number | string | undefined][] = [
      ["minLength", "minLength", ref.minLength],
      ["maxLength", "maxLength", ref.maxLength],
      ["minItems", "minLength", ref.minItems],
      ["maxItems", "maxLength", ref.maxItems],
      ["minimum", ref.exclusiveMinimum ? "gt" : "gte", ref.minimum],
      ["maximum", ref.exclusiveMaximum ? "lt" : "lte", ref.maximum],
      ["multipleOf", "multipleOf", ref.multipleOf],
      ["pattern", "regex", ref.pattern],
    ];

    this.checks = checks.flatMap(([keyword, name, value]) =>
      value === undefined || skipped.includes(keyword) ? [] : [{ name, value }]
    );

    const site = new RefSiteProperties(ref);

    this.added = isEmpty(site.properties) ? undefined : new ZodObjectProperties({
      context,
      generatorKey,
      destinationPath,
      properties: site.properties,
      required: site.required,
      modifiers,
    });

    this.modifiers = modifiers;
    this.deferred = this.ref.deferred;

    this.register({ imports: { zod: ["z"] }, destinationPath });
  }

  override toString(): string {
    const checks = this.checks.map(({ name, value }) =>
      name === "regex" ? `z.regex(new RegExp(${JSON.stringify(value)}))` : `z.${name}(${value})`
    );
    const checked = checks.length === 0 ? `${this.ref}` : `${this.ref}.check(${checks.join(", ")})`;
    const added = this.added === undefined ? "" : `.and(${this.added})`;

    return applyModifiers(`${checked}${added}`, this.modifiers);
  }
}
