// Classify every decision point under a folder by what it tests, to estimate
// what a Maybe/Nothing type could absorb. Same counting as complexity.ts.
// Usage: deno run -A scripts/classify-branches.ts <dir>
import ts from 'typescript'

const [dir] = Deno.args
if (dir === undefined) throw new Error('usage: classify-branches.ts <dir>')
const files: string[] = []
const walk = (path: string) => {
  for (const entry of Deno.readDirSync(path)) {
    const full = `${path}/${entry.name}`
    if (entry.isDirectory) walk(full)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) files.push(full)
  }
}
walk(dir)
if (files.length === 0) throw new Error(`no .ts files under ${dir}`)

type Kind =
  | 'optional chain ?.'
  | 'fallback ??'
  | 'absence test (=== undefined, === "", length)'
  | "toString: '' when absent"
  | 'dispatch (.with/.when)'
  | 'boolean logic (&&, ||)'
  | 'variant ternary'
  | 'if/loop/case/catch'

const counts = new Map<Kind, number>()
const add = (kind: Kind) => counts.set(kind, (counts.get(kind) ?? 0) + 1)
const examples = new Map<Kind, string[]>()
const note = (kind: Kind, text: string) => {
  const list = examples.get(kind) ?? []
  if (list.length < 4) list.push(text.replace(/\s+/g, ' ').slice(0, 90))
  examples.set(kind, list)
}

const isAbsenceTest = (node: ts.Expression, source: ts.SourceFile): boolean => {
  const text = node.getText(source)
  return /(===|!==)\s*(undefined|null|'')|\.length\s*(===|!==|>|<|>=|<=)\s*\d|^!?\w[\w.]*$/.test(text)
}

/** Whether `node` is inside a `toString` method. */
const insideToString = (node: ts.Node): boolean =>
  node.parent !== undefined &&
  ((ts.isMethodDeclaration(node.parent) && node.parent.name.getText() === 'toString') || insideToString(node.parent))

/** What a `? :` tests: a render of `''` in `toString`, an absence test, or a choice between variants. */
const toTernaryKind = (node: ts.ConditionalExpression, source: ts.SourceFile): Kind => {
  const rendersNothing = node.whenTrue.getText(source) === "''" || node.whenFalse.getText(source) === "''"
  if (insideToString(node) && rendersNothing) return "toString: '' when absent"
  if (/undefined|null|''|\.length/.test(node.condition.getText(source))) {
    return 'absence test (=== undefined, === "", length)'
  }
  return 'variant ternary'
}

for (const file of files) {
  const source = ts.createSourceFile(file, Deno.readTextFileSync(file), ts.ScriptTarget.Latest, true)
  const visit = (node: ts.Node) => {
    if (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node)) &&
      node.questionDotToken
    ) {
      add('optional chain ?.')
      note('optional chain ?.', node.getText(source))
    }
    if (ts.isBinaryExpression(node)) {
      const kind = node.operatorToken.kind
      if (kind === ts.SyntaxKind.QuestionQuestionToken || kind === ts.SyntaxKind.QuestionQuestionEqualsToken) {
        add('fallback ??')
        note('fallback ??', node.getText(source))
      } else if (kind === ts.SyntaxKind.AmpersandAmpersandToken || kind === ts.SyntaxKind.BarBarToken) {
        const absence = isAbsenceTest(node.left, source) && /undefined|null|''|length/.test(node.left.getText(source))
        const k: Kind = absence ? 'absence test (=== undefined, === "", length)' : 'boolean logic (&&, ||)'
        add(k)
        note(k, node.getText(source))
      }
    }
    if (ts.isConditionalExpression(node)) {
      const k = toTernaryKind(node, source)
      add(k)
      note(k, node.getText(source))
    }
    if (
      ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
      ['with', 'when'].includes(node.expression.name.text)
    ) {
      add('dispatch (.with/.when)')
    }
    if (
      ts.isIfStatement(node) || ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) ||
      ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isCaseClause(node) || ts.isCatchClause(node)
    ) {
      add('if/loop/case/catch')
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}

const total = [...counts.values()].reduce((a, b) => a + b, 0)
console.log(`decisions ${total}`)
for (const [kind, n] of [...counts].sort((a, b) => b[1] - a[1])) {
  console.log(`${String(n).padStart(4)}  ${String(Math.round((100 * n) / total)).padStart(3)}%  ${kind}`)
  for (const example of examples.get(kind) ?? []) console.log(`              ${example}`)
}
