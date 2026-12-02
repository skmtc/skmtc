/**
 * The copy of the `skmtc` plugin that the Claude directory reads.
 *
 * The directory refuses `.ts` files, lock files and frontmatter beyond plain
 * `key: value` lines from an organization it has not verified. The plugin in
 * `docs/skills` ships the skeleton and the complexity script as TypeScript, so
 * the directory gets its own folder: the Markdown of each skill in
 * `plugin.json`, with `name` and `description` as the only frontmatter, and
 * each mention of the skeleton or the script pointing at this repository.
 *
 * `deno task build-directory-plugin` writes it; verify-docs fails when it is
 * stale.
 */

import { extname, join, relative } from 'jsr:@std/path@^1'
import { parse } from 'jsr:@std/yaml@^1'
import { runGit } from './run-git.ts'

export const DIRECTORY_PLUGIN_DIR = 'directory-plugin'

const SKILL_SOURCE_URL = 'https://github.com/skmtc/skmtc/tree/main/deno/docs/skills/skmtc-generator'

/** Folders of a skill that hold code. The directory copy links to them instead. */
const CODE_FOLDERS = ['skeleton/', 'scripts/']

type Rewrite = { from: string; to: string }

/**
 * Each text that names a code file of the skill, and what the directory copy
 * says instead. The longer texts come first, because a shorter one is part of
 * them.
 */
const REWRITES: ReadonlyArray<Rewrite> = [
  // The directory refuses a command that downloads code and runs it, so the
  // copy runs a saved file and links to where it comes from.
  {
    from: '## 1. Measure\n\n```',
    to:
      `## 1. Measure\n\nSave [\`scripts/complexity.ts\`](${SKILL_SOURCE_URL}/scripts/complexity.ts) from this skill's source as \`complexity.ts\`, then run:\n\n\`\`\``,
  },
  {
    from: '3. **Measure.**\n',
    to:
      `3. **Measure.** With [\`scripts/complexity.ts\`](${SKILL_SOURCE_URL}/scripts/complexity.ts) from this skill's source saved as \`complexity.ts\`,\n`,
  },
  {
    from: '<this skill>/scripts/complexity.ts',
    to: 'complexity.ts',
  },
  {
    from: '`scripts/complexity.ts` in this skill',
    to:
      `[\`scripts/complexity.ts\`](${SKILL_SOURCE_URL}/scripts/complexity.ts) in this skill's source`,
  },
  {
    from: '`skeleton/` in this skill (`../skeleton/` from this file)',
    to: `[\`skeleton/\`](${SKILL_SOURCE_URL}/skeleton) in this skill's source`,
  },
  {
    from: '`skeleton/` in this skill.',
    to: `[\`skeleton/\`](${SKILL_SOURCE_URL}/skeleton) in this skill's source.`,
  },
  {
    from: '**Copy** `skeleton/` to your package location',
    to:
      `**Copy** [\`skeleton/\`](${SKILL_SOURCE_URL}/skeleton) from this skill's source to your package location`,
  },
  {
    from: '`skeleton/src/`',
    to: `[\`skeleton/src/\`](${SKILL_SOURCE_URL}/skeleton/src)`,
  },
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/

/** `name` and `description` on one line each, which the directory reads one way only. */
export const toPlainFrontmatter = (
  { path, text }: { path: string; text: string },
): string => {
  const match = FRONTMATTER.exec(text)
  if (!match) throw new Error(`${path}: no frontmatter`)

  const data: unknown = parse(match[1])
  if (
    !isRecord(data) || typeof data.name !== 'string' ||
    typeof data.description !== 'string'
  ) {
    throw new Error(`${path}: frontmatter needs a text name and description`)
  }

  const description = data.description.replace(/\s+/g, ' ').trim()
  const body = text.slice(match[0].length)

  return `---\nname: ${data.name}\ndescription: ${JSON.stringify(description)}\n---\n${body}`
}

/** Applies every rewrite, and fails when one finds nothing, so a moved sentence is noticed. */
export const rewriteCodeLinks = (
  files: ReadonlyMap<string, string>,
): Map<string, string> => {
  const rewritten = new Map(files)

  for (const { from, to } of REWRITES) {
    const hits = [...rewritten.entries()].filter(([, text]) => text.includes(from))
    if (hits.length === 0) {
      throw new Error(
        `directory plugin: no skill text holds ${JSON.stringify(from)}; update REWRITES`,
      )
    }
    for (const [path, text] of hits) {
      rewritten.set(path, text.replaceAll(from, to))
    }
  }

  return rewritten
}

const readSkillNames = async (skillsDir: string): Promise<string[]> => {
  const manifest: unknown = JSON.parse(
    await Deno.readTextFile(join(skillsDir, '.claude-plugin', 'plugin.json')),
  )
  if (!isRecord(manifest) || !Array.isArray(manifest.skills)) {
    throw new Error('plugin.json has no `skills` array')
  }
  return manifest.skills.map((entry) => String(entry).replace(/^\.\//, ''))
}

const isInCodeFolder = (path: string): boolean =>
  CODE_FOLDERS.some((folder) => path.startsWith(folder))

/** The Markdown files git tracks for one skill, relative to the skill. Any other kind of file fails. */
const readSkillMarkdown = async ({
  skillsDir,
  skill,
}: {
  skillsDir: string
  skill: string
}): Promise<Map<string, string>> => {
  const listed = await runGit(skillsDir, [
    'ls-files',
    '--cached',
    '-z',
    '--',
    skill,
  ])
  const paths = listed
    .split('\0')
    .filter((path) => path.length > 0)
    .map((path) => relative(skill, path))
    .filter((path) => !isInCodeFolder(path))
    .sort()

  const other = paths.filter((path) => extname(path) !== '.md')
  if (other.length > 0) {
    throw new Error(
      `${skill}: the directory takes only Markdown here, found ${other.join(', ')}`,
    )
  }

  const texts = await Promise.all(
    paths.map((path) => Deno.readTextFile(join(skillsDir, skill, path))),
  )
  return new Map(
    paths.map((path, index) => [`skills/${skill}/${path}`, texts[index]]),
  )
}

const toManifest = (
  { manifest, skills }: { manifest: unknown; skills: string[] },
): string => {
  if (!isRecord(manifest)) throw new Error('plugin.json is not an object')
  return `${
    JSON.stringify(
      {
        ...manifest,
        skills: skills.map((skill) => `./skills/${skill}`),
      },
      null,
      2,
    )
  }\n`
}

const README = `# Skmtc plugin for the Claude directory

This folder is written by \`deno task build-directory-plugin\` from
\`deno/docs/skills\`. Do not edit it by hand.

It holds the Markdown of the skills in \`plugin.json\`. The skeleton and the
complexity script of \`skmtc-generator\` stay in \`deno/docs/skills\`, and the
skills link to them on GitHub.
`

/** Every text file of the directory copy, keyed by its path in the copy. */
export const buildDirectoryPlugin = async (
  skillsDir: string,
): Promise<Map<string, string>> => {
  const skills = await readSkillNames(skillsDir)
  const perSkill = await Promise.all(
    skills.map((skill) => readSkillMarkdown({ skillsDir, skill })),
  )
  const markdown = rewriteCodeLinks(
    new Map(perSkill.flatMap((files) => [...files])),
  )

  const files = new Map<string, string>()
  for (const [path, text] of markdown) {
    files.set(
      path,
      path.endsWith('/SKILL.md') ? toPlainFrontmatter({ path, text }) : text,
    )
  }

  const manifest: unknown = JSON.parse(
    await Deno.readTextFile(join(skillsDir, '.claude-plugin', 'plugin.json')),
  )
  files.set('.claude-plugin/plugin.json', toManifest({ manifest, skills }))
  files.set('README.md', README)

  return files
}

/** Files copied as bytes: the plugin icon. */
export const BINARY_FILES = ['.claude-plugin/icon.png']
