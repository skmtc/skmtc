// Cyclomatic complexity per function, after ESLint's `complexity` rule:
// 1 + if, ?:, &&, ||, ??, logical assignment, case, catch, loops, `?.`,
// and each ts-pattern `.with` / `.when` arm. Nested functions count on their own.
// Usage: deno run -A scripts/complexity.ts <dir> [--top N] [--json out.json]
import ts from 'typescript'

const [dir, ...rest] = Deno.args
if (dir === undefined) throw new Error('usage: complexity.ts <dir> [--top N] [--json out.json]')
const topIndex = rest.indexOf('--top')
const top = topIndex === -1 ? 15 : Number(rest[topIndex + 1])
const jsonIndex = rest.indexOf('--json')
const jsonOut = jsonIndex === -1 ? undefined : rest[jsonIndex + 1]

type Fn = { file: string; name: string; line: number; complexity: number }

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

const isFunctionLike = (node: ts.Node): boolean =>
  ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) ||
  ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node)

const nameOf = (node: ts.Node, source: ts.SourceFile): string => {
  if (ts.isConstructorDeclaration(node)) {
    const owner = node.parent
    return `${ts.isClassDeclaration(owner) && owner.name ? owner.name.text : '?'}.constructor`
  }
  if ((ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node)) && node.name) {
    const owner = node.parent
    return `${ts.isClassDeclaration(owner) && owner.name ? owner.name.text : '?'}.${node.name.getText(source)}`
  }
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text
  if (ts.isVariableDeclaration(node.parent)) return node.parent.name.getText(source)
  if (ts.isPropertyAssignment(node.parent)) return node.parent.name.getText(source)
  return '(anonymous)'
}

const decision = (node: ts.Node): number => {
  if (
    ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isCaseClause(node) ||
    ts.isCatchClause(node) || ts.isForStatement(node) || ts.isForInStatement(node) ||
    ts.isForOfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)
  ) return 1
  if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind
    return [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.AmpersandAmpersandEqualsToken,
        ts.SyntaxKind.BarBarEqualsToken,
        ts.SyntaxKind.QuestionQuestionEqualsToken,
      ].includes(kind)
      ? 1
      : 0
  }
  if (
    (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node)) &&
    node.questionDotToken
  ) return 1
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const method = node.expression.name.text
    return method === 'with' || method === 'when' ? 1 : 0
  }
  return 0
}

const fns: Fn[] = []
for (const file of files) {
  const source = ts.createSourceFile(file, Deno.readTextFileSync(file), ts.ScriptTarget.Latest, true)
  const visit = (node: ts.Node, current: Fn | undefined) => {
    const own: Fn | undefined = isFunctionLike(node)
      ? {
        file: file.slice(dir.length + 1),
        name: nameOf(node, source),
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        complexity: 1,
      }
      : undefined
    if (own !== undefined) fns.push(own)
    else if (current !== undefined) current.complexity += decision(node)
    ts.forEachChild(node, (child) => visit(child, own ?? current))
  }
  visit(source, undefined)
}

const sorted = fns.toSorted((a, b) => b.complexity - a.complexity)
const total = fns.reduce((sum, fn) => sum + fn.complexity, 0)
console.log(
  `functions ${fns.length}, total ${total}, max ${sorted[0]?.complexity ?? 0}, over 10: ${
    fns.filter((fn) => fn.complexity > 10).length
  }, over 5: ${fns.filter((fn) => fn.complexity > 5).length}`,
)
for (const fn of sorted.slice(0, top)) {
  console.log(`${String(fn.complexity).padStart(3)}  ${fn.file}:${fn.line}  ${fn.name}`)
}
if (jsonOut !== undefined) Deno.writeTextFileSync(jsonOut, JSON.stringify(fns, null, 2))
