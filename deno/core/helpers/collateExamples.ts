import type { OasRef } from '../oas/ref/Ref.ts'
import type { OasSchema } from '../oas/schema/Schema.ts'
import { isEmpty } from './isEmpty.ts'
import { isObjectValue } from '@/oas/schema/siblings.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import { setOwn } from '@/helpers/ownKeys.ts'

/**
 * Arguments for collating examples from OpenAPI schemas.
 */
type CollatedExampleArgs = {
  /** The OpenAPI schema or reference to extract examples from */
  objectSchema: OasSchema | OasRef<'schema'> | undefined
  /** Current recursion depth. A schema deeper than 15 has no example. */
  depth: number
  /**
   * The `$ref` pointers already entered on THIS path, used to cut reference
   * cycles. Callers start collation without it; the function threads it.
   *
   * Path-scoped rather than global on purpose. A global set would also stop a
   * cycle, and would additionally drop the example for the SECOND of two
   * sibling uses of the same schema — silently emptying samples on every
   * document that reuses a type, which is most of them.
   */
  seen?: ReadonlySet<string>
}

/**
 * Recursively collates and builds example values from OpenAPI schemas.
 *
 * This function traverses OpenAPI schema structures and generates comprehensive
 * example values based on the schema definitions and any explicit examples provided.
 * It handles complex nested structures including objects, arrays, unions, and
 * references. The part of a schema past the depth limit of 15 is left out, and the
 * rest of the example is kept.
 *
 * The function prioritizes explicit examples when available and falls back to
 * generating examples from nested schemas. It's particularly useful for creating
 * realistic test data, API documentation examples, and mock responses.
 *
 * @param args - Configuration for example collation
 * @param args.objectSchema - The schema to extract examples from
 * @param args.depth - Current recursion depth, 0 for the first call
 * @returns Collated example value matching the schema structure, or undefined if no examples
 *
 * @example Basic schema examples
 * ```typescript
 * import { nothing, Present } from '@skmtc/core/Nothing'
 * import { OasNumber } from '@skmtc/core/OasNumber'
 * import { OasString } from '@skmtc/core/OasString'
 *
 * // String schema with example
 * const stringSchema = new OasString({
 *   title: nothing,
 *   description: nothing,
 *   format: nothing,
 *   default: nothing,
 *   pattern: nothing,
 *   enums: nothing,
 *   maxLength: nothing,
 *   minLength: nothing,
 *   example: new Present('john.doe@example.com')
 * });
 * const example = collateExamples({ objectSchema: stringSchema, depth: 0 });
 * console.log(example); // 'john.doe@example.com'
 *
 * // Number schema with example
 * const numberSchema = new OasNumber({
 *   title: nothing,
 *   description: nothing,
 *   default: nothing,
 *   example: new Present(42),
 *   enums: nothing,
 *   format: nothing,
 *   multipleOf: nothing,
 *   maximum: nothing,
 *   minimum: nothing
 * });
 * const numExample = collateExamples({ objectSchema: numberSchema, depth: 0 });
 * console.log(numExample); // 42
 * ```
 *
 * @example Object schema examples
 * ```typescript
 * import { nothing, Present } from '@skmtc/core/Nothing'
 * import { OasInteger } from '@skmtc/core/OasInteger'
 * import { OasObject } from '@skmtc/core/OasObject'
 * import { OasString } from '@skmtc/core/OasString'
 *
 * const toInteger = (example: number) =>
 *   new OasInteger({
 *     title: nothing,
 *     description: nothing,
 *     format: nothing,
 *     default: nothing,
 *     enums: nothing,
 *     example: new Present(example),
 *     multipleOf: nothing,
 *     maximum: nothing,
 *     minimum: nothing
 *   })
 *
 * const toString = (example: string) =>
 *   new OasString({
 *     title: nothing,
 *     description: nothing,
 *     format: nothing,
 *     default: nothing,
 *     pattern: nothing,
 *     enums: nothing,
 *     maxLength: nothing,
 *     minLength: nothing,
 *     example: new Present(example)
 *   })
 *
 * const userSchema = new OasObject({
 *   title: nothing,
 *   description: nothing,
 *   default: nothing,
 *   maxProperties: nothing,
 *   minProperties: nothing,
 *   enums: nothing,
 *   example: nothing,
 *   properties: {
 *     id: toInteger(123),
 *     name: toString('John Doe'),
 *     email: toString('john@example.com'),
 *     age: toInteger(30)
 *   }
 * });
 *
 * const userExample = collateExamples({ objectSchema: userSchema, depth: 0 });
 * console.log(userExample);
 * // {
 * //   id: 123,
 * //   name: 'John Doe',
 * //   email: 'john@example.com',
 * //   age: 30
 * // }
 * ```
 *
 * @example Array schema examples
 * ```typescript
 * import { nothing, Present } from '@skmtc/core/Nothing'
 * import { OasArray } from '@skmtc/core/OasArray'
 * import { OasString } from '@skmtc/core/OasString'
 *
 * // Array of strings: the items give the example of one item
 * const tagsSchema = new OasArray({
 *   title: nothing,
 *   description: nothing,
 *   example: nothing,
 *   maxItems: nothing,
 *   minItems: nothing,
 *   enums: nothing,
 *   defaultValue: nothing,
 *   items: new OasString({
 *     title: nothing,
 *     description: nothing,
 *     format: nothing,
 *     default: nothing,
 *     pattern: nothing,
 *     enums: nothing,
 *     maxLength: nothing,
 *     minLength: nothing,
 *     example: new Present('featured')
 *   })
 * });
 *
 * const arrayExample = collateExamples({ objectSchema: tagsSchema, depth: 0 });
 * console.log(arrayExample); // ['featured']
 * ```
 *
 * @example Union schema examples
 * ```typescript
 * import { nothing, Present } from '@skmtc/core/Nothing'
 * import { OasNumber } from '@skmtc/core/OasNumber'
 * import { OasString } from '@skmtc/core/OasString'
 * import { OasUnion } from '@skmtc/core/OasUnion'
 *
 * // Union of string and number
 * const unionSchema = new OasUnion({
 *   title: nothing,
 *   description: nothing,
 *   example: nothing,
 *   default: nothing,
 *   members: [
 *     new OasString({
 *       title: nothing,
 *       description: nothing,
 *       format: nothing,
 *       default: nothing,
 *       pattern: nothing,
 *       enums: nothing,
 *       maxLength: nothing,
 *       minLength: nothing,
 *       example: new Present('text-value')
 *     }),
 *     new OasNumber({
 *       title: nothing,
 *       description: nothing,
 *       default: nothing,
 *       example: new Present(99),
 *       enums: nothing,
 *       format: nothing,
 *       multipleOf: nothing,
 *       maximum: nothing,
 *       minimum: nothing
 *     })
 *   ]
 * });
 *
 * const unionExample = collateExamples({ objectSchema: unionSchema, depth: 0 });
 * console.log(unionExample); // 'text-value' (first member with example, as the union has none of its own)
 * ```
 *
 * @example Reference resolution
 * ```typescript
 * import type { OasRef } from '@skmtc/core/OasRef'
 *
 * // A `$ref` to `#/components/schemas/Address`, as the parser gives it. Its
 * // target is an object whose properties have the examples below.
 * declare const addressRef: OasRef<'schema'>
 *
 * const refExample = collateExamples({ objectSchema: addressRef, depth: 0 });
 * console.log(refExample);
 * // {
 * //   street: '123 Main St',
 * //   city: 'Springfield'
 * // }
 * ```
 *
 * @example Depth limit and missing schemas
 * ```typescript
 * import { nothing, Present } from '@skmtc/core/Nothing'
 * import { OasString } from '@skmtc/core/OasString'
 *
 * const nameSchema = new OasString({
 *   title: nothing,
 *   description: nothing,
 *   format: nothing,
 *   default: nothing,
 *   pattern: nothing,
 *   enums: nothing,
 *   maxLength: nothing,
 *   minLength: nothing,
 *   example: new Present('Jane')
 * });
 *
 * // A schema at depth 16 is past the limit
 * const deepExample = collateExamples({ objectSchema: nameSchema, depth: 16 });
 * console.log(deepExample); // undefined
 *
 * // A missing schema has no example
 * const emptyExample = collateExamples({ objectSchema: undefined, depth: 0 });
 * console.log(emptyExample); // undefined
 * ```
 *
 * @example Using in API documentation generation
 * ```typescript
 * import type { OasSchema } from '@skmtc/core/OasSchema'
 *
 * class ApiDocGenerator {
 *   generateExampleResponse(responseSchema: OasSchema) {
 *     const example = collateExamples({ objectSchema: responseSchema, depth: 0 });
 *
 *     if (example !== undefined) {
 *       return {
 *         description: 'Example response',
 *         value: example
 *       };
 *     }
 *
 *     return { description: 'No example available' };
 *   }
 * }
 * ```
 */
export const collateExamples = ({ objectSchema, depth, seen }: CollatedExampleArgs): unknown => {
  if (!objectSchema) {
    return undefined
  }

  if (depth > 15) {
    return undefined
  }

  switch (objectSchema.type) {
    case 'ref': {
      // A schema that reaches itself has no finite example, so the recursive
      // key is omitted and collation continues around it.
      //
      // Without this the example would repeat the cycle until the depth limit,
      // and a cycle of intersection members, which add no depth, would not end.
      return collateRef({ ref: objectSchema, depth: depth + 1, seen })
    }

    case 'object': {
      const example = omitNothing(objectSchema.example)

      if (example !== undefined) {
        return example
      }

      const output: Record<string, unknown> = {}

      Object.entries(objectSchema.properties).forEach(([key, value]) => {
        if (value.type === 'custom') {
          return
        }

        const propertyExample = collateExamples({
          objectSchema: value,
          depth: depth + 1,
          seen
        })

        if (propertyExample !== undefined) {
          setOwn(output, key, propertyExample)
        }
      })

      return isEmpty(output) ? undefined : output
    }

    case 'array': {
      const example = omitNothing(objectSchema.example)

      if (example !== undefined) {
        return example
      }

      const itemsExample = collateExamples({
        objectSchema: objectSchema.items,
        depth: depth + 1,
        seen
      })

      return itemsExample !== undefined ? [itemsExample] : undefined
    }

    case 'string':
      return omitNothing(objectSchema.example)

    case 'number':
      return omitNothing(objectSchema.example)

    case 'integer':
      return omitNothing(objectSchema.example)

    case 'boolean':
      return omitNothing(objectSchema.example)

    case 'unknown':
      return omitNothing(objectSchema.example)

    case 'union': {
      const example = omitNothing(objectSchema.example)

      if (example !== undefined) {
        return example
      }

      for (const member of objectSchema.members) {
        const unionExample = collateExamples({
          objectSchema: member,
          depth: depth + 1,
          seen
        })

        if (unionExample !== undefined) {
          return unionExample
        }
      }
      return undefined
    }

    case 'intersection': {
      const example = omitNothing(objectSchema.example)

      if (example !== undefined) {
        return example
      }

      // A value matches every member, so the examples of objects are one object.
      // Its members are as deep as the intersection: they are one value.
      const memberExamples = objectSchema.members
        .map(member =>
          member.isRef()
            ? collateRef({ ref: member, depth, seen })
            : collateExamples({ objectSchema: member, depth, seen })
        )
        .filter(example => example !== undefined)

      // The `null` of a nullable member is no example of the whole when
      // another member has a value: `null` stays only when it is all there is.
      const values = memberExamples.filter(example => example !== null)
      const examples = values.length > 0 ? values : memberExamples

      return examples.every(isObjectValue) ? toMergedExample(examples) : examples[0]
    }

    default: {
      const _exhaustive: never = objectSchema
      throw new Error(`Unhandled schema type: ${(_exhaustive as any).type}`)
    }
  }
}

type CollateRefArgs = {
  ref: OasRef<'schema'>
  /** The depth of the schema that the reference resolves to. */
  depth: number
  seen: ReadonlySet<string> | undefined
}

/** The example of what a reference resolves to. A reference on the path to itself, or one that names nothing, has none. */
const collateRef = ({ ref, depth, seen }: CollateRefArgs): unknown => {
  if (seen?.has(ref.$ref)) {
    return undefined
  }

  try {
    return collateExamples({
      objectSchema: ref.resolve(),
      depth,
      seen: new Set(seen ?? []).add(ref.$ref)
    })
  } catch (error) {
    if (DanglingRefError.is(error)) {
      return undefined
    }

    throw error
  }
}

/**
 * The examples as one object, as `Object.assign` gives it: the keys in the
 * order they first appear, and the last value of a key wins. Each key is
 * written with `setOwn`, so a key `__proto__` stays a key.
 */
const toMergedExample = (
  examples: Record<string, unknown>[]
): Record<string, unknown> | undefined => {
  if (examples.length === 0) {
    return undefined
  }

  const merged: Record<string, unknown> = {}

  examples.forEach(example => {
    Object.keys(example).forEach(key => setOwn(merged, key, example[key]))
  })

  return merged
}
