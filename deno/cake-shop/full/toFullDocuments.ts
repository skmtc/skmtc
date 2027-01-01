import { edgeCases } from '../edgeCases.ts'
import { isRecord, merge } from '../merge.ts'
import { type Site, type SiteVersion, sites, TAG, toSharedSchemas } from './sites.ts'

const VERSIONS: SiteVersion[] = ['3.0', '3.1', '3.2']

const SCHEMAS = '#/components/schemas/'

/** `nullable-beside-ref-3-0` as `NullableBesideRef30`. */
const toPascalCase = (id: string) =>
  id
    .split('-')
    .map(word => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join('')

/** The name in Full of the schema `X` of a site. */
export const toSiteName = (id: string): string => `EdgeCase${toPascalCase(id)}`

/** `value` with each reference to a schema of `names` as a reference to its new name. */
const rename = (value: unknown, names: Record<string, string>): unknown => {
  if (Array.isArray(value)) {
    return value.map(item => rename(item, names))
  }

  if (!isRecord(value)) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => {
      const target = key === '$ref' && typeof child === 'string' ? child.slice(SCHEMAS.length) : ''
      const renamed =
        typeof child === 'string' && child.startsWith(SCHEMAS) ? names[target] : undefined

      return [key, renamed === undefined ? rename(child, names) : `${SCHEMAS}${renamed}`]
    })
  )
}

/**
 * The names in Full of the schemas that the sites share. A site refers to
 * `Obj`, and Main must not get a schema with a name that plain.
 */
const toSharedNames = (version: SiteVersion): Record<string, string> =>
  Object.fromEntries(Object.keys(toSharedSchemas(version)).map(name => [name, `EdgeCase${name}`]))

/** The part of a document that one site adds, with its schemas under their names in Full. */
const toSitePart = ({ id, schemas, document }: Site, version: SiteVersion): unknown => {
  if (schemas === undefined) {
    return document?.(version) ?? {}
  }

  const own = schemas(version)
  const siteName = toSiteName(id)
  const names = {
    ...toSharedNames(version),
    ...Object.fromEntries(
      Object.keys(own).map(name => [name, name === 'X' ? siteName : `${siteName}${name}`])
    )
  }

  const renamed = Object.entries(own).map(([name, schema]) => [
    names[name],
    rename(name === 'X' && isRecord(schema) ? { [TAG]: id, ...schema } : schema, names)
  ])

  return { components: { schemas: Object.fromEntries(renamed) } }
}

/** The page that has an entry for each case. */
export const EDGE_CASES_PAGE = 'https://docs.skmtc.dev/docs/openapi-edge-cases'

/**
 * The title and the description of Full. Main has its own, and a catalog
 * that lists the two documents must not show one name twice.
 */
const INFO = {
  title: 'Cake Shop Full',
  description: [
    'The Cake Shop API with one more schema or operation for each OpenAPI edge case that Skmtc decides.',
    'An edge case is a place where the result of a run can surprise the author of a document.',
    'Each of these schemas and operations has the key `x-skmtc-edge-case` with the name of its case.',
    `Find what Skmtc does for each case at ${EDGE_CASES_PAGE}.`
  ].join(' ')
}

const toDocument = (main: unknown, version: SiteVersion): unknown => {
  const sharedNames = toSharedNames(version)
  const shared = Object.entries(toSharedSchemas(version)).map(([name, schema]) => [
    sharedNames[name],
    schema
  ])

  const parts = edgeCases
    .filter(({ versions }) => versions.includes(version))
    .flatMap(({ id }) => sites.filter(site => site.id === id))
    .map(site => toSitePart(site, version))

  return parts.reduce(merge, merge(main, { info: INFO, components: { schemas: Object.fromEntries(shared) } }))
}

/**
 * The text of the three documents of Cake Shop Full, by file name. Each is
 * the Main document of its version with one site for each edge case that the
 * version has. A site has the tag `x-skmtc-edge-case` with the id of its case.
 */
export const toFullDocuments = async (): Promise<Record<string, string>> => {
  const documents = await Promise.all(
    VERSIONS.map(async version => {
      const main = JSON.parse(
        await Deno.readTextFile(new URL(`../main/main.${version}.json`, import.meta.url))
      )

      return [`full.${version}.json`, `${JSON.stringify(toDocument(main, version), null, 2)}\n`]
    })
  )

  return Object.fromEntries(documents)
}
