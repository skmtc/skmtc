import { type TaggedSite, toTaggedSites } from '../full/toTaggedSites.ts'
import { FORM_TAG } from './forms.ts'

/**
 * Each object of a document that has the tag `x-skmtc-form`: the schema or
 * the operation of a form of Cake Shop Names, with the keys from the root of
 * the document to it.
 */
export const toTaggedForms = (document: unknown): TaggedSite[] =>
  toTaggedSites(document, [], FORM_TAG)
