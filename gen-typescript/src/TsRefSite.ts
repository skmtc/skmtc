import { isEmpty } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { GenerateContextType, GeneratorKey, Modifiers, OasRef } from '@skmtc/core'
import { applyModifiers } from './applyModifiers.ts'
import { RefSiteProperties } from './RefSiteProperties.ts'
import { TsObjectProperties } from './TsObject.ts'
import { TsRef } from './TsRef.ts'

type TsRefSiteArgs = {
  context: GenerateContextType
  destinationPath: string
  ref: OasRef<'schema'>
  modifiers: Modifiers
  generatorKey: GeneratorKey
}

/**
 * A reference whose keywords change which values it accepts
 * (`{ allOf: [{ $ref: Owner }], properties: { email } }`): the model by
 * name, and the properties the site adds (`Owner & {email: string}`).
 * Other keywords (`minLength`, `minItems`) have no form in a type, so the
 * site is the name alone. The project's gen-zod clone checks them.
 *
 * As core's `hasValueSiblings` advises, the site refers to the model by
 * name: an inline copy of a model whose property is this site does not end.
 */
export class TsRefSite extends TsSnippet {
  type = 'ref' as const
  name: string
  ref: TsRef
  added: TsObjectProperties | undefined
  modifiers: Modifiers

  constructor({ context, generatorKey, destinationPath, ref, modifiers }: TsRefSiteArgs) {
    super({ context, generatorKey, stackTrail: ref.stackTrail.clone() })

    this.ref = new TsRef({ context, destinationPath, ref, modifiers: { required: true }, schema: ref })
    this.name = this.ref.name

    const site = new RefSiteProperties(ref)

    this.added = isEmpty(site.properties)
      ? undefined
      : new TsObjectProperties({
          context,
          generatorKey,
          destinationPath,
          properties: site.properties,
          required: site.required,
          modifiers
        })

    this.modifiers = modifiers
  }

  override toString(): string {
    return this.added === undefined
      ? applyModifiers(`${this.ref}`, this.modifiers)
      : applyModifiers(`${this.ref} & ${this.added}`, this.modifiers)
  }
}
