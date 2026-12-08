/**
 * The keys of other tools that `forge normalize` maps to `x-forge-*` keys:
 * Fern's `x-fern-*` and Cloudflare's `x-sensitive` (spec §4.1). They are
 * read for compatibility with Cloudflare's CLI generator. A native
 * `x-forge-*` key wins over its vendor key, as in Forge, and an enrichment
 * wins over both (spec R0). Only the vendor keys whose native key this
 * generator reads are here.
 *
 * Ported from cloudflare/forge `src/bin/forge/normalize/vendor/fern.rs` and
 * `cloudflare.rs`, at commit 0d18774. Copyright Cloudflare, Inc. Licensed
 * under Apache-2.0. Each class reads one kind of object, as Forge's
 * normalizers do.
 */
import * as v from 'valibot'
import { checkExtensions } from './checkExtensions.ts'
import { type Availability, availabilitySchema } from './enrichments.ts'
import {
  type ExtensionFieldsArgs,
  ForgeParameterExtensions,
  ForgeSchemaExtensions,
  groupNameSchema,
} from './ForgeExtensions.ts'

/** The vendor keys of an Operation Object, by the native key each maps to. */
const operationVendorSchema = v.object({
  /** `x-forge-group-name`. Forge writes an array of plain names as a dotted string; both read the same here. */
  'x-fern-sdk-group-name': v.optional(groupNameSchema),
  /** `x-forge-method-name`. */
  'x-fern-sdk-method-name': v.optional(v.string()),
  /** `x-forge-availability`. */
  'x-fern-availability': v.optional(availabilitySchema),
})

/**
 * The vendor keys of an Operation Object, checked. A value of the wrong type
 * is left out. `x-fern-ignore` is not read, as its native key `x-forge-skip`
 * is not.
 */
export class OperationVendorExtensions {
  group: string[] | undefined
  name: string | undefined
  availability: Availability | undefined

  constructor({ extensionFields }: ExtensionFieldsArgs) {
    const keys = checkExtensions(operationVendorSchema, extensionFields).values

    this.group = keys['x-fern-sdk-group-name']
    this.name = keys['x-fern-sdk-method-name']
    this.availability = keys['x-fern-availability']
  }
}

/** The vendor keys of a Parameter Object: `x-fern-parameter-name` maps to `x-forge-parameter-name`. */
const parameterVendorSchema = v.object({ 'x-fern-parameter-name': v.optional(v.string()) })

/** What the keys of a Parameter Object give: the native `x-forge-*` key, else the vendor key that Forge maps to it. */
export class ParameterKeys {
  /** `x-forge-parameter-name`, else `x-fern-parameter-name`. */
  name: string | undefined
  /** A sentence for each `x-forge-*` value left out. */
  problems: string[]

  constructor({ extensionFields }: ExtensionFieldsArgs) {
    const forge = new ForgeParameterExtensions({ extensionFields })

    const vendor = checkExtensions(parameterVendorSchema, extensionFields).values

    this.name = forge.name ?? vendor['x-fern-parameter-name']
    this.problems = forge.problems
  }
}

/** The vendor keys of a Schema Object, by the native key each maps to. */
const schemaVendorSchema = v.object({
  /** `x-forge-property-name`. */
  'x-fern-property-name': v.optional(v.string()),
  /** `x-forge-sensitive`. */
  'x-sensitive': v.optional(v.boolean()),
})

/** The vendor keys of a parameter's or a property's schema, checked. */
class SchemaVendorExtensions {
  name: string | undefined
  sensitive: boolean | undefined

  constructor({ extensionFields }: ExtensionFieldsArgs) {
    const keys = checkExtensions(schemaVendorSchema, extensionFields).values

    this.name = keys['x-fern-property-name']
    this.sensitive = keys['x-sensitive']
  }
}

/**
 * What the keys of a parameter's or a property's schema give: the native
 * `x-forge-*` key, else the vendor key that Forge maps to it.
 */
export class SchemaKeys {
  /** `x-forge-property-name`, else `x-fern-property-name`. */
  name: string | undefined
  /** `x-forge-sensitive`, else `x-sensitive`. */
  sensitive: boolean | undefined
  /** A sentence for each `x-forge-*` value left out. */
  problems: string[]

  constructor({ extensionFields }: ExtensionFieldsArgs) {
    const forge = new ForgeSchemaExtensions({ extensionFields })
    const vendor = new SchemaVendorExtensions({ extensionFields })

    this.name = forge.name ?? vendor.name
    this.sensitive = forge.sensitive ?? vendor.sensitive
    this.problems = forge.problems
  }
}
