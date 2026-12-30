/**
 * Helpers for tests that build parts of the parsed document by hand.
 *
 * The constructor of each document class takes every `Maybe` input, so a test
 * that sets only a few of them spreads the class's filler first:
 *
 * @example
 * ```ts
 * import { fillers } from '@skmtc/core/testing'
 * import { OasString } from '@skmtc/core/OasString'
 * import { Present } from '@skmtc/core/Nothing'
 *
 * const email = new OasString({ ...fillers.OasString, format: new Present('email') })
 * ```
 *
 * This entry is for tests only. `@skmtc/core` itself does not import it.
 *
 * @module
 */
import { type Nothing, nothing } from '@/dsl/Nothing.ts'
import { type RunSettings, toRunSettings } from '@/types/Settings.ts'

/** Each `Maybe` input of `OasArray` as `nothing`. */
export type OasArrayFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly maxItems: Nothing
  readonly minItems: Nothing
  readonly enums: Nothing
  readonly defaultValue: Nothing
}

/** Each `Maybe` input of `OasBoolean` as `nothing`. */
export type OasBooleanFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly enums: Nothing
  readonly default: Nothing
}

/** Each `Maybe` input of `OasContact` as `nothing`. */
export type OasContactFiller = {
  readonly name: Nothing
  readonly url: Nothing
  readonly email: Nothing
}

/** Each `Maybe` input of `OasDiscriminator` as `nothing`. */
export type OasDiscriminatorFiller = {
  readonly defaultMapping: Nothing
}

/** Each `Maybe` input of `OasExample` as `nothing`. */
export type OasExampleFiller = {
  readonly summary: Nothing
  readonly description: Nothing
  readonly value: Nothing
  readonly dataValue: Nothing
  readonly serializedValue: Nothing
  readonly externalValue: Nothing
}

/** Each `Maybe` input of `OasExternalDocs` as `nothing`. */
export type OasExternalDocsFiller = {
  readonly description: Nothing
}

/** Each `Maybe` input of `OasHeader` as `nothing`. */
export type OasHeaderFiller = {
  readonly description: Nothing
  readonly schema: Nothing
}

/** Each `Maybe` input of `OasInfo` as `nothing`. */
export type OasInfoFiller = {
  readonly description: Nothing
  readonly termsOfService: Nothing
  readonly contact: Nothing
  readonly license: Nothing
}

/** Each `Maybe` input of `OasInteger` as `nothing`. */
export type OasIntegerFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly format: Nothing
  readonly default: Nothing
  readonly enums: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly multipleOf: Nothing
  readonly maximum: Nothing
  readonly minimum: Nothing
}

/** Each `Maybe` input of `OasIntersection` as `nothing`. */
export type OasIntersectionFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly default: Nothing
  readonly externalDocs: Nothing
}

/** Each `Maybe` input of `OasLicense` as `nothing`. */
export type OasLicenseFiller = {
  readonly name: Nothing
  readonly url: Nothing
}

/** Each `Maybe` input of `OasLink` as `nothing`. */
export type OasLinkFiller = {
  readonly description: Nothing
  readonly operationRef: Nothing
  readonly operationId: Nothing
  readonly server: Nothing
}

/** Each `Maybe` input of `OasMediaType` as `nothing`. */
export type OasMediaTypeFiller = {
  readonly schema: Nothing
  readonly itemSchema: Nothing
  readonly itemEncoding: Nothing
}

/** Each `Maybe` input of `OasNumber` as `nothing`. */
export type OasNumberFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly default: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly enums: Nothing
  readonly format: Nothing
  readonly multipleOf: Nothing
  readonly maximum: Nothing
  readonly minimum: Nothing
}

/** Each `Maybe` input of `OasObject` as `nothing`. */
export type OasObjectFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly default: Nothing
  readonly additionalProperties: Nothing
  readonly maxProperties: Nothing
  readonly minProperties: Nothing
  readonly enums: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly externalDocs: Nothing
}

/** Each `Maybe` input of `OasOperation` as `nothing`. */
export type OasOperationFiller = {
  readonly summary: Nothing
  readonly description: Nothing
  readonly requestBody: Nothing
  readonly security: Nothing
  readonly servers: Nothing
  readonly operationId: Nothing
  readonly externalDocs: Nothing
  readonly pathItem: Nothing
}

/** Each `Maybe` input of `OasParameter` as `nothing`. */
export type OasParameterFiller = {
  readonly description: Nothing
  readonly schema: Nothing
  readonly style: Nothing
}

/** Each `Maybe` input of `OasPathItem` as `nothing`. */
export type OasPathItemFiller = {
  readonly summary: Nothing
  readonly description: Nothing
  readonly servers: Nothing
}

/** Each `Maybe` input of `OasRequestBody` as `nothing`. */
export type OasRequestBodyFiller = {
  readonly description: Nothing
}

/** Each `Maybe` input of `OasResponse` as `nothing`. */
export type OasResponseFiller = {
  readonly summary: Nothing
  readonly description: Nothing
}

/** Each `Maybe` input of `OasHttpSecurityScheme` as `nothing`. */
export type OasHttpSecuritySchemeFiller = {
  readonly description: Nothing
  readonly bearerFormat: Nothing
}

/** Each `Maybe` input of `OasApiKeySecurityScheme` as `nothing`. */
export type OasApiKeySecuritySchemeFiller = {
  readonly description: Nothing
}

/** Each `Maybe` input of `OasOAuth2SecurityScheme` as `nothing`. */
export type OasOAuth2SecuritySchemeFiller = {
  readonly description: Nothing
  readonly oauth2MetadataUrl: Nothing
}

/** Each flow of `OasOAuth2SecurityScheme` as `nothing`. */
export type OasOAuth2FlowsFiller = {
  readonly authorizationCode: Nothing
  readonly clientCredentials: Nothing
  readonly implicit: Nothing
  readonly password: Nothing
  readonly deviceAuthorization: Nothing
}

/** Each `Maybe` input of `OasOpenIdSecurityScheme` as `nothing`. */
export type OasOpenIdSecuritySchemeFiller = {
  readonly description: Nothing
}

/** Each `Maybe` input of `OasServer` as `nothing`. */
export type OasServerFiller = {
  readonly description: Nothing
  readonly name: Nothing
}

/** Each `Maybe` input of `OasServerVariable` as `nothing`. */
export type OasServerVariableFiller = {
  readonly description: Nothing
  readonly enums: Nothing
}

/** Each `Maybe` input of `OasString` as `nothing`. */
export type OasStringFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly format: Nothing
  readonly default: Nothing
  readonly pattern: Nothing
  readonly enums: Nothing
  readonly maxLength: Nothing
  readonly minLength: Nothing
  readonly example: Nothing
  readonly examples: Nothing
}

/** Each `Maybe` input of `OasTag` as `nothing`. */
export type OasTagFiller = {
  readonly description: Nothing
  readonly summary: Nothing
  readonly parent: Nothing
  readonly kind: Nothing
  readonly externalDocs: Nothing
}

/** Each `Maybe` input of `OasUnion` as `nothing`. */
export type OasUnionFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly discriminator: Nothing
  readonly example: Nothing
  readonly examples: Nothing
  readonly default: Nothing
  readonly externalDocs: Nothing
}

/** Each `Maybe` input of `OasUnknown` as `nothing`. */
export type OasUnknownFiller = {
  readonly title: Nothing
  readonly description: Nothing
  readonly example: Nothing
  readonly examples: Nothing
}

/** Each `Maybe` input of `OasVoid` as `nothing`. */
export type OasVoidFiller = {
  readonly title: Nothing
  readonly description: Nothing
}

/** Each `Maybe` input of `OasWebhook` as `nothing`. */
export type OasWebhookFiller = {
  readonly summary: Nothing
  readonly description: Nothing
  readonly requestBody: Nothing
  readonly security: Nothing
  readonly servers: Nothing
  readonly operationId: Nothing
  readonly externalDocs: Nothing
  readonly pathItem: Nothing
}

/** The filler of each document class, by class name, and the settings of a run. */
export type Fillers = {
  /** The settings of a run whose host gives none: each one has its default. */
  readonly RunSettings: RunSettings
  readonly OasArray: OasArrayFiller
  readonly OasBoolean: OasBooleanFiller
  readonly OasContact: OasContactFiller
  readonly OasDiscriminator: OasDiscriminatorFiller
  readonly OasExample: OasExampleFiller
  readonly OasExternalDocs: OasExternalDocsFiller
  readonly OasHeader: OasHeaderFiller
  readonly OasInfo: OasInfoFiller
  readonly OasInteger: OasIntegerFiller
  readonly OasIntersection: OasIntersectionFiller
  readonly OasLicense: OasLicenseFiller
  readonly OasLink: OasLinkFiller
  readonly OasMediaType: OasMediaTypeFiller
  readonly OasNumber: OasNumberFiller
  readonly OasObject: OasObjectFiller
  readonly OasOperation: OasOperationFiller
  readonly OasParameter: OasParameterFiller
  readonly OasPathItem: OasPathItemFiller
  readonly OasRequestBody: OasRequestBodyFiller
  readonly OasResponse: OasResponseFiller
  readonly OasHttpSecurityScheme: OasHttpSecuritySchemeFiller
  readonly OasApiKeySecurityScheme: OasApiKeySecuritySchemeFiller
  readonly OasOAuth2SecurityScheme: OasOAuth2SecuritySchemeFiller
  readonly OasOAuth2Flows: OasOAuth2FlowsFiller
  readonly OasOpenIdSecurityScheme: OasOpenIdSecuritySchemeFiller
  readonly OasServer: OasServerFiller
  readonly OasServerVariable: OasServerVariableFiller
  readonly OasString: OasStringFiller
  readonly OasTag: OasTagFiller
  readonly OasUnion: OasUnionFiller
  readonly OasUnknown: OasUnknownFiller
  readonly OasVoid: OasVoidFiller
  readonly OasWebhook: OasWebhookFiller
}

/**
 * Every `Maybe` input of each document class as `nothing`. Spread the
 * class's filler first, then give the inputs the test sets:
 * `new OasTag({ ...fillers.OasTag, name: 'pets' })`. `RunSettings` has the
 * default of each setting: `{ ...fillers.RunSettings, basePath: 'src' }`.
 */
export const fillers: Fillers = Object.freeze({
  RunSettings: Object.freeze(toRunSettings(undefined)),
  OasArray: Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing,
    maxItems: nothing,
    minItems: nothing,
    enums: nothing,
    defaultValue: nothing
  }),
  OasBoolean: Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing,
    enums: nothing,
    default: nothing
  }),
  OasContact: Object.freeze({
    name: nothing,
    url: nothing,
    email: nothing
  }),
  OasDiscriminator: Object.freeze({
    defaultMapping: nothing
  }),
  OasExample: Object.freeze({
    summary: nothing,
    description: nothing,
    value: nothing,
    dataValue: nothing,
    serializedValue: nothing,
    externalValue: nothing
  }),
  OasExternalDocs: Object.freeze({
    description: nothing
  }),
  OasHeader: Object.freeze({
    description: nothing,
    schema: nothing
  }),
  OasInfo: Object.freeze({
    description: nothing,
    termsOfService: nothing,
    contact: nothing,
    license: nothing
  }),
  OasInteger: Object.freeze({
    title: nothing,
    description: nothing,
    format: nothing,
    default: nothing,
    enums: nothing,
    example: nothing,
    examples: nothing,
    multipleOf: nothing,
    maximum: nothing,
    minimum: nothing
  }),
  OasIntersection: Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing,
    default: nothing,
    externalDocs: nothing
  }),
  OasLicense: Object.freeze({
    name: nothing,
    url: nothing
  }),
  OasLink: Object.freeze({
    description: nothing,
    operationRef: nothing,
    operationId: nothing,
    server: nothing
  }),
  OasMediaType: Object.freeze({
    schema: nothing,
    itemSchema: nothing,
    itemEncoding: nothing
  }),
  OasNumber: Object.freeze({
    title: nothing,
    description: nothing,
    default: nothing,
    example: nothing,
    examples: nothing,
    enums: nothing,
    format: nothing,
    multipleOf: nothing,
    maximum: nothing,
    minimum: nothing
  }),
  OasObject: Object.freeze({
    title: nothing,
    description: nothing,
    default: nothing,
    additionalProperties: nothing,
    maxProperties: nothing,
    minProperties: nothing,
    enums: nothing,
    example: nothing,
    examples: nothing,
    externalDocs: nothing
  }),
  OasOperation: Object.freeze({
    summary: nothing,
    description: nothing,
    requestBody: nothing,
    security: nothing,
    servers: nothing,
    operationId: nothing,
    externalDocs: nothing,
    pathItem: nothing
  }),
  OasParameter: Object.freeze({
    description: nothing,
    schema: nothing,
    style: nothing
  }),
  OasPathItem: Object.freeze({
    summary: nothing,
    description: nothing,
    servers: nothing
  }),
  OasRequestBody: Object.freeze({
    description: nothing
  }),
  OasResponse: Object.freeze({
    summary: nothing,
    description: nothing
  }),
  OasHttpSecurityScheme: Object.freeze({
    description: nothing,
    bearerFormat: nothing
  }),
  OasApiKeySecurityScheme: Object.freeze({
    description: nothing
  }),
  OasOAuth2SecurityScheme: Object.freeze({
    description: nothing,
    oauth2MetadataUrl: nothing
  }),
  OasOAuth2Flows: Object.freeze({
    authorizationCode: nothing,
    clientCredentials: nothing,
    implicit: nothing,
    password: nothing,
    deviceAuthorization: nothing
  }),
  OasOpenIdSecurityScheme: Object.freeze({
    description: nothing
  }),
  OasServer: Object.freeze({
    description: nothing,
    name: nothing
  }),
  OasServerVariable: Object.freeze({
    description: nothing,
    enums: nothing
  }),
  OasString: Object.freeze({
    title: nothing,
    description: nothing,
    format: nothing,
    default: nothing,
    pattern: nothing,
    enums: nothing,
    maxLength: nothing,
    minLength: nothing,
    example: nothing,
    examples: nothing
  }),
  OasTag: Object.freeze({
    description: nothing,
    summary: nothing,
    parent: nothing,
    kind: nothing,
    externalDocs: nothing
  }),
  OasUnion: Object.freeze({
    title: nothing,
    description: nothing,
    discriminator: nothing,
    example: nothing,
    examples: nothing,
    default: nothing,
    externalDocs: nothing
  }),
  OasUnknown: Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing
  }),
  OasVoid: Object.freeze({
    title: nothing,
    description: nothing
  }),
  OasWebhook: Object.freeze({
    summary: nothing,
    description: nothing,
    requestBody: nothing,
    security: nothing,
    servers: nothing,
    operationId: nothing,
    externalDocs: nothing,
    pathItem: nothing
  })
})
