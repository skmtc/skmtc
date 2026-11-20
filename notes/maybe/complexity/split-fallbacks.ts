// Split `a ?? b` by its right side: an empty default, another literal, or a value from another source.
// Usage: deno run -A scripts/split-fallbacks.ts <dir>
import ts from 'typescript'
const [dir] = Deno.args
if (dir === undefined) throw new Error('usage: split-fallbacks.ts <dir>')
const counts: Record<string, number> = {}

/** What the right side of `a ?? b` is. */
const toFallbackKind = (right: string): string => {
  if (/^(\{\}|\[\])$/.test(right)) return 'empty collection {} []'
  if (/^(''|false|true|0)$/.test(right)) return "empty value '' false true 0"
  if (/^['"`]/.test(right)) return 'other literal'
  return 'another source (precedence)'
}
const walk = (path: string) => {
  for (const entry of Deno.readDirSync(path)) {
    const full = `${path}/${entry.name}`
    if (entry.isDirectory) walk(full)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      const source = ts.createSourceFile(full, Deno.readTextFileSync(full), ts.ScriptTarget.Latest, true)
      const visit = (node: ts.Node) => {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
          const kind = toFallbackKind(node.right.getText(source))
          counts[kind] = (counts[kind] ?? 0) + 1
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
  }
}
walk(dir)
console.log(counts)
