import { isGeneratorSource } from '../shared/target.ts'
import { toInlineText, unwrapChain } from '../shared/nodes.ts'

/**
 * `skmtc/no-undefined-maybe` — test a `Maybe` field with `Nothing.is`.
 *
 * A value that the document leaves out is `nothing`, not `undefined`:
 * `description`, `default`, `enums`, `format`, `requestBody`,
 * `discriminator`, and the others in `MAYBE_FIELDS`. `nothing` is an
 * object, so each old absence test still type-checks, because TypeScript
 * allows `=== undefined` on any type, and gives the wrong answer:
 *
 * ```ts
 * schema.description === undefined   // always false
 * schema.example ?? fallback          // never takes the fallback
 * schema.format ? a : b               // always a
 * schema.pattern?.length              // reads .length on nothing
 * schema.description === ''           // always false: prose is normalized
 * ```
 *
 * The output changes with no error. The correct test is
 * `Nothing.is(schema.description)`. Where a field can also be `undefined`
 * (`Modifiers.description`), read it through `Maybe.fromUndefined` first.
 *
 * Deno lint has no type information, so the rule matches the field NAME.
 *
 * ## Known false positives
 *
 * - A generator's own object with a field of the same name, for example a
 *   vendor extension read into `{ description?: string }`. Keep the test and
 *   add `// deno-lint-ignore skmtc/no-undefined-maybe` with the reason.
 *
 * ## Known false negatives
 *
 * - A destructured or aliased field: `const { description } = schema`.
 * - Computed access: `schema['description']`.
 * - A negated or compound test, other than `!field` and `field && …`.
 * - `??` after an optional chain: `document?.info.description ?? fallback`.
 *   The chain gives `undefined` when `document` is absent, so the fallback is
 *   correct for that case. The rule cannot tell that case from a `Maybe`
 *   field that is `nothing`.
 * - `schema`, `style` and `custom`, which are `Maybe`s on some core classes.
 *   Generators use these names for values of their own.
 * - A method that gives a `Maybe`: `operation.toSuccessSchema() ?? fallback`.
 */

/** The `@skmtc/core` fields that are `Maybe<T>`: `nothing` when the document leaves them out. */
const MAYBE_FIELDS = new Set([
  'description',
  'summary',
  'title',
  'example',
  'default',
  'defaultValue',
  'enums',
  'format',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'minProperties',
  'maxProperties',
  'security',
  'servers',
  'operationId',
  'requestBody',
  'externalDocs',
  'pathItem',
  'discriminator',
  'objectProperties',
  'recordProperties',
  'typeName'
])

/** Prose fields: the parser turns blank text into `nothing`, so `''` never occurs. */
const PROSE_FIELDS = new Set(['description', 'summary', 'title'])

const EQUALITY = new Set(['===', '!==', '==', '!='])

const HINT =
  'A Maybe field is `nothing` when the document leaves it out, never `undefined`, and `nothing` is ' +
  'an object, so this test gives the wrong answer with no type error. Test it with ' +
  '`Nothing.is(field)`. Where the field can also be undefined ' +
  '(Modifiers.description), read it through `Maybe.fromUndefined(field)` first.'

/** The field name when `node` reads a Maybe field by name (`a.description`, `a?.description`). */
const toMaybeField = (node: Deno.lint.Node): string | undefined => {
  const expression = unwrapChain(node)
  if (expression.type !== 'MemberExpression' || expression.computed) return undefined
  if (expression.property.type !== 'Identifier') return undefined
  return MAYBE_FIELDS.has(expression.property.name) ? expression.property.name : undefined
}

const isUndefined = (node: Deno.lint.Node): boolean =>
  (node.type === 'Identifier' && node.name === 'undefined') ||
  (node.type === 'UnaryExpression' && node.operator === 'void')

const isEmptyString = (node: Deno.lint.Node): boolean =>
  node.type === 'Literal' && node.value === ''

export const noUndefinedMaybe: Deno.lint.Rule = {
  create(context) {
    if (!isGeneratorSource(context.filename)) return {}
    const { sourceCode } = context

    const report = (node: Deno.lint.Node, field: Deno.lint.Node, test: string) => {
      context.report({
        node,
        message: `${toInlineText(sourceCode, field)} is a Maybe field: ${test}`,
        hint: HINT
      })
    }

    /** Reports `node` when it is a Maybe field read as a condition. */
    const checkTruthiness = (node: Deno.lint.Node) => {
      if (toMaybeField(node) !== undefined) report(node, node, 'nothing is truthy, so this test is always true')
    }

    return {
      BinaryExpression(node) {
        if (!EQUALITY.has(node.operator)) return

        for (const [field, other] of [[node.left, node.right], [node.right, node.left]]) {
          const name = toMaybeField(field)
          if (name === undefined) continue

          if (isUndefined(other)) {
            report(node, field, 'it is nothing when left out, so a test against undefined never matches')
          } else if (isEmptyString(other) && PROSE_FIELDS.has(name)) {
            report(node, field, "blank text is nothing, so a test against '' never matches")
          }
        }
      },
      LogicalExpression(node) {
        if (node.operator === '??') {
          // `document?.servers ?? []`: the chain gives `undefined` when its
          // object is absent, so `??` does take the fallback there.
          if (node.left.type !== 'ChainExpression' && toMaybeField(node.left) !== undefined) {
            report(node, node.left, 'nothing is not nullish, so ?? never takes the fallback')
          }
          return
        }

        checkTruthiness(node.left)
      },
      AssignmentExpression(node) {
        if (node.operator === '??=' && toMaybeField(node.left) !== undefined) {
          report(node, node.left, 'nothing is not nullish, so ??= never assigns')
        }
      },
      MemberExpression(node) {
        if (node.optional && toMaybeField(node.object) !== undefined) {
          report(node, node.object, 'nothing is not nullish, so ?. reads the property of nothing')
        }
      },
      CallExpression(node) {
        if (node.optional && toMaybeField(node.callee) !== undefined) {
          report(node, node.callee, 'nothing is not nullish, so ?.() calls nothing')
        }
      },
      IfStatement(node) {
        checkTruthiness(node.test)
      },
      ConditionalExpression(node) {
        checkTruthiness(node.test)
      },
      WhileStatement(node) {
        checkTruthiness(node.test)
      },
      UnaryExpression(node) {
        if (node.operator === '!') checkTruthiness(node.argument)
      }
    }
  }
}
