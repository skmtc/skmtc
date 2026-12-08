import { parse as parseYaml } from '@std/yaml'

type Artifacts = Record<string, string>

const markdownDocs = (artifacts: Artifacts): [string, string][] =>
  Object.entries(artifacts).filter(([path]) => path.endsWith('.md'))

/**
 * Every `` [`Type`](#anchor) `` link (the only links the generator emits: the
 * `$ref`s a document links to) lands on the `<a id>` of a heading in the same
 * document, and no two of those anchors in a document are the same. Ignores
 * plain-text links, which may come from the spec's own descriptions.
 */
export const checkAnchorLinks = (artifacts: Artifacts): string[] => {
  const violations: string[] = []

  for (const [path, content] of markdownDocs(artifacts)) {
    const ids = [...content.matchAll(/^#{1,6} <a id="([^"]+)"><\/a>/gm)].map(match => match[1])
    const anchors = new Set(ids)

    if (anchors.size !== ids.length) {
      violations.push(`${path}: ${ids.length - anchors.size} heading anchors are not unique`)
    }

    for (const link of content.matchAll(/\[`[^`]+`\]\(#([^)]+)\)/g)) {
      if (!anchors.has(link[1])) {
        violations.push(`${path}: link "#${link[1]}" has no matching heading anchor`)
      }
    }
  }

  return violations
}

/**
 * The index and catalog are internally consistent: `index.json` is valid JSON
 * with one record per operation document, and every link in the top index, each
 * per-tag index, and the catalog points to an artifact that was emitted.
 */
export const checkIndexIntegrity = (artifacts: Artifacts): string[] => {
  const violations: string[] = []
  const has = (path: string): boolean => Object.hasOwn(artifacts, path)

  // A contents page is `index.md`, or `index<suffix>.md` with the project's generatedSuffix.
  const isContentsPage = (path: string): boolean => /\/index(\.[\w-]+)?\.md$/.test(path)
  const topIndexKey = Object.keys(artifacts).find(
    path => isContentsPage(path) && path.slice(0, path.lastIndexOf('/')).endsWith('/docs')
  )

  if (topIndexKey === undefined) {
    return ['no top index (docs/index.md) emitted']
  }

  // `<base>/docs/`
  const docsPrefix = topIndexKey.slice(0, topIndexKey.lastIndexOf('/') + 1)
  const catalogKey = `${docsPrefix}index.json`

  // An expandable object's page (`docs/_types/`) is not an operation document.
  const opDocs = Object.keys(artifacts).filter(
    path =>
      path.startsWith(docsPrefix) &&
      path.endsWith('.md') &&
      !isContentsPage(path) &&
      !path.startsWith(`${docsPrefix}_types/`)
  )

  if (!has(catalogKey)) {
    violations.push('no catalog (docs/index.json) emitted')
  } else {
    try {
      const catalog = JSON.parse(artifacts[catalogKey])

      if (catalog.operations.length !== opDocs.length) {
        violations.push(
          `catalog lists ${catalog.operations.length} operations but ${opDocs.length} operation docs exist`
        )
      }

      for (const operation of catalog.operations) {
        if (!has(`${docsPrefix}${operation.file}`)) {
          violations.push(`catalog references "${operation.file}", which was not emitted`)
        }
      }
    } catch (error) {
      violations.push(`catalog is not valid JSON: ${error instanceof Error ? error.message : error}`)
    }
  }

  for (const [path, content] of Object.entries(artifacts)) {
    if (!isContentsPage(path)) {
      continue
    }

    const dir = path.slice(0, path.lastIndexOf('/') + 1)

    for (const link of content.matchAll(/\]\(([^)#]+)\)/g)) {
      const target = link[1]

      if (target.startsWith('http')) {
        continue
      }

      if (!has(`${dir}${target}`)) {
        violations.push(`${path}: link "${target}" points at a file that was not emitted`)
      }
    }
  }

  return violations
}

/** Every operation document opens with frontmatter that parses as YAML and carries the core keys. */
export const checkFrontmatter = (artifacts: Artifacts): string[] => {
  const violations: string[] = []

  for (const [path, content] of markdownDocs(artifacts)) {
    if (!content.startsWith('---\n')) {
      continue
    }

    const end = content.indexOf('\n---', 4)

    if (end === -1) {
      violations.push(`${path}: unterminated frontmatter`)
      continue
    }

    try {
      const frontmatter = parseYaml(content.slice(4, end))

      if (typeof frontmatter !== 'object' || frontmatter === null) {
        violations.push(`${path}: frontmatter is not a mapping`)
        continue
      }

      // An operation's document names its operation; an object's page names its schema.
      const keys = 'type' in frontmatter && frontmatter.type === 'schema' ? ['type', 'name', 'title'] : ['type', 'method', 'path']

      for (const key of keys) {
        if (!(key in frontmatter)) {
          violations.push(`${path}: frontmatter missing "${key}"`)
        }
      }
    } catch (error) {
      violations.push(`${path}: frontmatter is not valid YAML: ${error instanceof Error ? error.message : error}`)
    }
  }

  return violations
}

/** Every fenced ```json example block parses as JSON. */
export const checkJsonExamples = (artifacts: Artifacts): string[] => {
  const violations: string[] = []

  for (const [path, content] of markdownDocs(artifacts)) {
    for (const block of content.matchAll(/```json\n([\s\S]*?)\n```/g)) {
      try {
        JSON.parse(block[1])
      } catch (error) {
        violations.push(`${path}: invalid JSON example: ${error instanceof Error ? error.message : error}`)
      }
    }
  }

  return violations
}

/** Every document has balanced code fences. */
export const checkCodeFences = (artifacts: Artifacts): string[] =>
  markdownDocs(artifacts).flatMap(([path, content]) => {
    const fences = (content.match(/```/g) ?? []).length

    return fences % 2 === 0 ? [] : [`${path}: unbalanced code fences (${fences})`]
  })

/** Run every structural invariant, returning all violations (empty = pass). */
/**
 * Every `` [`Type`](page.md) `` link (a link to an expandable object's page)
 * points at a page that was emitted, relative to the document it is in.
 */
export const checkPageLinks = (artifacts: Artifacts): string[] => {
  const violations: string[] = []

  for (const [path, content] of markdownDocs(artifacts)) {
    const dir = path.slice(0, path.lastIndexOf('/') + 1)

    for (const link of content.matchAll(/\[`[^`]+`\]\(([^)#]+\.md)\)/g)) {
      const target = decodeURI(new URL(link[1], `file:///${dir}`).pathname).slice(1)

      if (!Object.hasOwn(artifacts, target)) {
        violations.push(`${path}: link "${link[1]}" points at a page that was not emitted`)
      }
    }
  }

  return violations
}

export const checkAll = (artifacts: Artifacts): string[] => [
  ...checkAnchorLinks(artifacts),
  ...checkPageLinks(artifacts),
  ...checkIndexIntegrity(artifacts),
  ...checkFrontmatter(artifacts),
  ...checkJsonExamples(artifacts),
  ...checkCodeFences(artifacts)
]
