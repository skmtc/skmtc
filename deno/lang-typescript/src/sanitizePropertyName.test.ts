import { assertEquals } from '@std/assert/equals'
import { List } from '@/src/List.ts'
import { sanitizePropertyName } from '@/src/sanitizePropertyName.ts'
import { toParameterVariable } from '@/src/toParameterVariable.ts'

// Every word that a module cannot use as a variable name.
const reservedWords =
  'arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield'.split(
    ' '
  )

// Each has a property of `Object.prototype`, which a lookup in an object finds.
const inheritedNames = ['constructor', 'toString', 'valueOf', 'hasOwnProperty']

// `-default` gives a reserved word when it is in camel case.
const otherNames = ['id', '1st', '123', '-', '', ' ', '-default', 'class *', "it's", 'X-Request-ID']

Deno.test('sanitizePropertyName gives a pattern that a module can run, for any name', async () => {
  for (const name of [...reservedWords, ...inheritedNames, ...otherNames]) {
    const pattern = List.fromKeys({ [name]: true }).toObject(sanitizePropertyName).toString()
    // A module, because only a module reserves `await`.
    const code = `export const read = object => {
      const ${pattern} = object
      return ${toParameterVariable(name)}
    }`
    const { read } = await import(`data:application/javascript,${encodeURIComponent(code)}`)

    assertEquals(read({ [name]: 'value' }), 'value', pattern)
  }
})

// `FunctionParameter` and `toPathTemplate` use this variable for the property.
Deno.test('sanitizePropertyName does not rename words that JavaScript does not reserve', () => {
  for (const name of ['int', 'boolean', 'native', 'abstract', 'async', 'using']) {
    assertEquals(sanitizePropertyName(name), name)
    assertEquals(toParameterVariable(name), name)
  }
})

Deno.test('sanitizePropertyName escapes a quoted name so the destructuring pattern parses', () => {
  for (const name of ["it's", 'a\\b', 'line\nbreak']) {
    const pattern = sanitizePropertyName(name).toString()
    // Destructure with the pattern, then rebuild the object from the same key and binding.
    const roundTrip: unknown = new Function('o', `const { ${pattern} } = o; return { ${pattern} }`)(
      {
        [name]: 1
      }
    )

    assertEquals(roundTrip, { [name]: 1 })
  }
  assertEquals(sanitizePropertyName("it's").toString(), "'it\\'s': itS")
})

// Reserved words
Deno.test('sanitizePropertyName converts "return" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('return')
  assertEquals(sanitized.toString(), 'return: returnValue')
})

Deno.test('sanitizePropertyName converts "default" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('default')
  assertEquals(sanitized.toString(), 'default: defaultValue')
})

Deno.test('sanitizePropertyName converts "if" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('if')
  assertEquals(sanitized.toString(), 'if: ifValue')
})

Deno.test('sanitizePropertyName converts "function" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('function')
  assertEquals(sanitized.toString(), 'function: functionValue')
})

Deno.test('sanitizePropertyName converts "var" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('var')
  assertEquals(sanitized.toString(), 'var: varValue')
})

Deno.test('sanitizePropertyName converts "null" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('null')
  assertEquals(sanitized.toString(), 'null: nullValue')
})

Deno.test('sanitizePropertyName converts "true" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('true')
  assertEquals(sanitized.toString(), 'true: trueValue')
})

Deno.test('sanitizePropertyName converts "false" protected keyword to key-value format', () => {
  const sanitized = sanitizePropertyName('false')
  assertEquals(sanitized.toString(), 'false: falseValue')
})

// Invalid Identifiers Tests - Spaces
Deno.test('sanitizePropertyName converts "with space" to key-value format', () => {
  const sanitized = sanitizePropertyName('with space')
  assertEquals(sanitized.toString(), "'with space': withSpace")
})

Deno.test('sanitizePropertyName converts "multiple   spaces" to key-value format', () => {
  const sanitized = sanitizePropertyName('multiple   spaces')
  assertEquals(sanitized.toString(), "'multiple   spaces': multipleSpaces")
})

Deno.test('sanitizePropertyName converts "leading and trailing spaces" to key-value format', () => {
  const sanitized = sanitizePropertyName(' leading trailing ')
  assertEquals(sanitized.toString(), "' leading trailing ': leadingTrailing")
})

// Invalid Identifiers Tests - Dots
Deno.test('sanitizePropertyName converts "with.dot" to key-value format', () => {
  const sanitized = sanitizePropertyName('with.dot')
  assertEquals(sanitized.toString(), "'with.dot': withDot")
})

Deno.test('sanitizePropertyName converts "nested.property.name" to key-value format', () => {
  const sanitized = sanitizePropertyName('nested.property.name')
  assertEquals(sanitized.toString(), "'nested.property.name': nestedPropertyName")
})

// Invalid Identifiers Tests - Dashes
Deno.test('sanitizePropertyName converts "kebab-case-name" to key-value format', () => {
  const sanitized = sanitizePropertyName('kebab-case-name')
  assertEquals(sanitized.toString(), "'kebab-case-name': kebabCaseName")
})

Deno.test('sanitizePropertyName converts "with-dash" to key-value format', () => {
  const sanitized = sanitizePropertyName('with-dash')
  assertEquals(sanitized.toString(), "'with-dash': withDash")
})

// Invalid Identifiers Tests - Slashes
Deno.test('sanitizePropertyName converts "with/slash" to key-value format', () => {
  const sanitized = sanitizePropertyName('with/slash')
  assertEquals(sanitized.toString(), "'with/slash': withSlash")
})

Deno.test('sanitizePropertyName converts "path/to/resource" to key-value format', () => {
  const sanitized = sanitizePropertyName('path/to/resource')
  assertEquals(sanitized.toString(), "'path/to/resource': pathToResource")
})

// Invalid Identifiers Tests - Special Characters
Deno.test('sanitizePropertyName converts "with@symbol" to key-value format', () => {
  const sanitized = sanitizePropertyName('with@symbol')
  assertEquals(sanitized.toString(), "'with@symbol': withSymbol")
})

Deno.test('sanitizePropertyName converts "with#hash" to key-value format', () => {
  const sanitized = sanitizePropertyName('with#hash')
  assertEquals(sanitized.toString(), "'with#hash': withHash")
})

Deno.test('sanitizePropertyName converts "with!bang" to key-value format', () => {
  const sanitized = sanitizePropertyName('with!bang')
  assertEquals(sanitized.toString(), "'with!bang': withBang")
})

Deno.test('sanitizePropertyName converts "with%percent" to key-value format', () => {
  const sanitized = sanitizePropertyName('with%percent')
  assertEquals(sanitized.toString(), "'with%percent': withPercent")
})

Deno.test('sanitizePropertyName converts "with&ampersand" to key-value format', () => {
  const sanitized = sanitizePropertyName('with&ampersand')
  assertEquals(sanitized.toString(), "'with&ampersand': withAmpersand")
})

// Invalid Identifiers Tests - Starts with Number
Deno.test('sanitizePropertyName converts "123numeric" to key-value format', () => {
  const sanitized = sanitizePropertyName('123numeric')
  assertEquals(sanitized.toString(), "'123numeric': _123numeric")
})

Deno.test('sanitizePropertyName converts "1stPlace" to key-value format', () => {
  const sanitized = sanitizePropertyName('1stPlace')
  assertEquals(sanitized.toString(), "'1stPlace': _1stPlace")
})

// Invalid Identifiers Tests - Mixed Special Characters
Deno.test('sanitizePropertyName converts "get-user/by-id@v2" to key-value format', () => {
  const sanitized = sanitizePropertyName('get-user/by-id@v2')
  assertEquals(sanitized.toString(), "'get-user/by-id@v2': getUserByIdV2")
})

Deno.test('sanitizePropertyName converts "api.v2.users-list" to key-value format', () => {
  const sanitized = sanitizePropertyName('api.v2.users-list')
  assertEquals(sanitized.toString(), "'api.v2.users-list': apiV2UsersList")
})

// Invalid Identifiers Tests - Unicode/International Characters
// Note: Unicode letters like 'é' are valid in JavaScript identifiers
Deno.test('sanitizePropertyName returns "café" as-is (valid identifier with Unicode)', () => {
  const sanitized = sanitizePropertyName('café')
  assertEquals(sanitized, 'café')
})

Deno.test('sanitizePropertyName converts "hello👋" to key-value format', () => {
  const sanitized = sanitizePropertyName('hello👋')
  assertEquals(sanitized.toString(), "'hello👋': hello")
})

// Valid Identifiers Tests - CamelCase
Deno.test('sanitizePropertyName returns "validName" as-is', () => {
  const sanitized = sanitizePropertyName('validName')
  assertEquals(sanitized, 'validName')
})

Deno.test('sanitizePropertyName returns "userId" as-is', () => {
  const sanitized = sanitizePropertyName('userId')
  assertEquals(sanitized, 'userId')
})

Deno.test('sanitizePropertyName returns "camelCase" as-is', () => {
  const sanitized = sanitizePropertyName('camelCase')
  assertEquals(sanitized, 'camelCase')
})

// Valid Identifiers Tests - PascalCase
Deno.test('sanitizePropertyName returns "PascalCase" as-is', () => {
  const sanitized = sanitizePropertyName('PascalCase')
  assertEquals(sanitized, 'PascalCase')
})

Deno.test('sanitizePropertyName returns "UserProfile" as-is', () => {
  const sanitized = sanitizePropertyName('UserProfile')
  assertEquals(sanitized, 'UserProfile')
})

// Valid Identifiers Tests - With Underscores
Deno.test('sanitizePropertyName returns "_private" as-is', () => {
  const sanitized = sanitizePropertyName('_private')
  assertEquals(sanitized, '_private')
})

Deno.test('sanitizePropertyName returns "__proto__" as-is', () => {
  const sanitized = sanitizePropertyName('__proto__')
  assertEquals(sanitized, '__proto__')
})

Deno.test('sanitizePropertyName returns "user_id" as-is', () => {
  const sanitized = sanitizePropertyName('user_id')
  assertEquals(sanitized, 'user_id')
})

Deno.test('sanitizePropertyName returns "_" as-is', () => {
  const sanitized = sanitizePropertyName('_')
  assertEquals(sanitized, '_')
})

// Valid Identifiers Tests - With Dollar Sign
Deno.test('sanitizePropertyName returns "$jquery" as-is', () => {
  const sanitized = sanitizePropertyName('$jquery')
  assertEquals(sanitized, '$jquery')
})

Deno.test('sanitizePropertyName returns "$value" as-is', () => {
  const sanitized = sanitizePropertyName('$value')
  assertEquals(sanitized, '$value')
})

Deno.test('sanitizePropertyName returns "$" as-is', () => {
  const sanitized = sanitizePropertyName('$')
  assertEquals(sanitized, '$')
})

// Valid Identifiers Tests - With Numbers (not starting)
Deno.test('sanitizePropertyName returns "name123" as-is', () => {
  const sanitized = sanitizePropertyName('name123')
  assertEquals(sanitized, 'name123')
})

Deno.test('sanitizePropertyName returns "test1" as-is', () => {
  const sanitized = sanitizePropertyName('test1')
  assertEquals(sanitized, 'test1')
})

// Valid Identifiers Tests - Single Character
Deno.test('sanitizePropertyName returns "a" as-is', () => {
  const sanitized = sanitizePropertyName('a')
  assertEquals(sanitized, 'a')
})

Deno.test('sanitizePropertyName returns "x" as-is', () => {
  const sanitized = sanitizePropertyName('x')
  assertEquals(sanitized, 'x')
})

// Valid Identifiers Tests - All Caps
Deno.test('sanitizePropertyName returns "API" as-is', () => {
  const sanitized = sanitizePropertyName('API')
  assertEquals(sanitized, 'API')
})

Deno.test('sanitizePropertyName returns "HTTP" as-is', () => {
  const sanitized = sanitizePropertyName('HTTP')
  assertEquals(sanitized, 'HTTP')
})
