import type { CustomValue, OasRef, OasSchema } from '@skmtc/core'

/**
 * The properties that the keywords next to a reference add at its site
 * (`{ allOf: [{ $ref: Owner }], required: ['email'], properties: { email } }`):
 * each property the site names in `properties` or `required`, as the copy
 * `resolve()` makes holds it, and the names the site requires.
 *
 * This clone and the project's gen-zod clone render such a site as the
 * model's name with these properties added (`Owner & {email: string}`,
 * `owner.and(z.object({email: z.string()}))`), so both read them here.
 */
export class RefSiteProperties {
  properties: Record<string, OasSchema | OasRef<'schema'> | CustomValue>
  required: string[]

  constructor(ref: OasRef<'schema'>) {
    const target = ref.resolve()
    // Only an object holds properties; `toSkippedSiblings` reports the site's
    // properties next to any other target, and the router logs them.
    const targetProperties = 'properties' in target ? (target.properties ?? {}) : {}

    this.required = ref.required ?? []

    const names = new Set([...Object.keys(ref.properties ?? {}), ...this.required])

    this.properties = Object.fromEntries(
      [...names].flatMap(name => {
        const property = targetProperties[name]

        return property === undefined ? [] : [[name, property]]
      })
    )
  }
}
