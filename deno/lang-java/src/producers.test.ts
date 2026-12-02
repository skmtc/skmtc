import { assertEquals } from '@std/assert'
import { JavaAnnotation, JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaDoc, JavaDocParam, JavaDocText } from '@/src/JavaDoc.ts'
import { JavaEnum, JavaEnumConstant } from '@/src/JavaEnum.ts'
import { JavaIndented } from '@/src/JavaIndented.ts'
import { JavaList } from '@/src/JavaList.ts'
import { JavaComponent, JavaRecord } from '@/src/JavaRecord.ts'
import { JavaChain } from '@/src/JavaChain.ts'
import { JavaClassBody } from '@/src/JavaClassBody.ts'
import { JavaIdentifier } from '@/src/JavaIdentifier.ts'
import { JavaMethod, JavaParameter } from '@/src/JavaMethod.ts'
import { JavaPathTemplate } from '@/src/JavaPathTemplate.ts'
import { createMethod } from '@/src/createIdentifier.ts'

Deno.test('JavaList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${JavaList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${JavaList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
  assertEquals(`${JavaList.toCommaLines(['a', 'b'])}`, 'a,\nb')
  assertEquals(`${JavaList.toLines(['a', 'b'])}`, 'a\nb')
})

Deno.test('JavaIndented puts two spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new JavaIndented('a\n\nb')}`, '  a\n\n  b')
})

Deno.test('JavaBlock renders braces, and {} for no items', () => {
  assertEquals(`${new JavaBlock(['int a = 1;', undefined, 'return a;'])}`, '{\n  int a = 1;\n\n  return a;\n}')
  assertEquals(`${new JavaBlock(['a;', 'b;'], { separator: '\n' })}`, '{\n  a;\n  b;\n}')
  assertEquals(`${new JavaBlock([undefined])}`, '{}')
})

Deno.test('JavaBlock reads its items when it renders', () => {
  const items: string[] = []
  const block = new JavaBlock(items)

  items.push('return null;')

  assertEquals(`${block}`, '{\n  return null;\n}')
})

Deno.test('JavaDoc renders a doc comment, and nothing for no text', () => {
  assertEquals(
    `${new JavaDoc({ text: 'A pet.\n\nIt has an owner. ' })}`,
    '/**\n * A pet.\n *\n * It has an owner.\n */\n'
  )
  assertEquals(`${new JavaDoc()}`, '')
  assertEquals(`${new JavaDoc({ text: '  ' })}`, '')
})

Deno.test('JavaDoc describes each component that has a description', () => {
  const javadoc = new JavaDoc({
    text: 'An order.',
    params: [
      new JavaDocParam({ name: 'id', text: 'The id of the order.' }),
      new JavaDocParam({ name: 'notes', text: undefined }),
      undefined
    ]
  })

  assertEquals(`${javadoc}`, '/**\n * An order.\n *\n * @param id The id of the order.\n */\n')

  assertEquals(
    `${new JavaDoc({ params: [new JavaDocParam({ name: 'id', text: 'The id.' })] })}`,
    '/**\n * @param id The id.\n */\n'
  )
  assertEquals(`${new JavaDoc({ params: [new JavaDocParam({ name: 'id', text: '' })] })}`, '')
})

Deno.test('JavaDocText keeps text from ending the comment or starting a tag', () => {
  assertEquals(`${new JavaDocText('a */ b')}`, 'a *&#47; b')
  assertEquals(`${new JavaDocText('@deprecated use <b> & c')}`, '&#64;deprecated use &lt;b&gt; &amp; c')
  // The trap: Java reads a backslash and `u` as an escape in a comment too.
  assertEquals(`${new JavaDocText('C:\\users')}`, 'C:&#92;users')
  assertEquals(`${new JavaDocText('A\uFEFF pet\0.')}`, 'A pet.')
})

Deno.test('JavaAnnotation renders with and without arguments', () => {
  assertEquals(`${new JavaAnnotation({ name: 'JsonValue' })}`, '@JsonValue')
  assertEquals(
    `${new JavaAnnotation({ name: 'JsonProperty', arguments: '"id"' })}`,
    '@JsonProperty("id")'
  )
  assertEquals(`${new JavaAnnotation({ name: 'Size', arguments: 0 })}`, '@Size(0)')
})

Deno.test('JavaAnnotations puts its separator after each annotation, and renders nothing for none', () => {
  assertEquals(`${JavaAnnotations.toLines(['@A', undefined, '@B'])}`, '@A\n@B\n')
  assertEquals(`${JavaAnnotations.toInline(['@A', '@B'])}`, '@A @B ')
  assertEquals(`${JavaAnnotations.toInline([undefined])}`, '')
})

Deno.test('JavaRecord renders its components and its body', () => {
  const record = new JavaRecord({
    components: [
      new JavaComponent({ name: 'id', type: 'String', annotations: ['@JsonProperty("id")'] }),
      undefined,
      new JavaComponent({ name: 'count', type: 'Long' })
    ]
  })

  assertEquals(`${record}`, '(\n  @JsonProperty("id") String id,\n  Long count\n) {}')
})

Deno.test('JavaRecord renders () for no component, and its members in the body', () => {
  assertEquals(`${new JavaRecord({ components: [] })}`, '() {}')
  assertEquals(
    `${new JavaRecord({ components: ['Long value'], members: ['public Count {}'] })}`,
    '(\n  Long value\n) {\n  public Count {}\n}'
  )
})

Deno.test('JavaRecord reads its components when it renders', () => {
  const components: string[] = []
  const record = new JavaRecord({ components })

  components.push('String id')

  assertEquals(`${record}`, '(\n  String id\n) {}')
})

Deno.test('JavaEnum renders its constants, the semicolon and its members', () => {
  const javaEnum = new JavaEnum({
    constants: [
      new JavaEnumConstant({ name: 'PENDING', arguments: '"pending"' }),
      new JavaEnumConstant({ name: 'SHIPPED', arguments: '"shipped"', description: 'On its way.' })
    ],
    members: ['private final String value;']
  })

  assertEquals(
    `${javaEnum}`,
    `{
  PENDING("pending"),
  /**
   * On its way.
   */
  SHIPPED("shipped");

  private final String value;
}`
  )
})

Deno.test('JavaEnumConstant with no argument has no parentheses', () => {
  assertEquals(`${new JavaEnum({ constants: [new JavaEnumConstant({ name: 'A' })] })}`, '{\n  A;\n}')
})

Deno.test('JavaMethod renders its parameters and its body, and is void with no return type', () => {
  const method = new JavaMethod({
    parameters: [new JavaParameter({ name: 'petId', type: 'Long' }), undefined, 'String name'],
    statements: ['return null;']
  })

  assertEquals(`${method}`, '(Long petId, String name) {\n  return null;\n}')
  assertEquals(method.returnType, 'void')
  assertEquals(new JavaMethod({ returnType: 'Pet', parameters: [], statements: [] }).returnType, 'Pet')
})

Deno.test('JavaClassBody reads its methods when it renders', () => {
  const methods: string[] = []
  const body = new JavaClassBody({ members: ['int a;'], methods })

  methods.push('void b() {}')

  assertEquals(`${body}`, '{\n  int a;\n\n  void b() {}\n}')
})

Deno.test('JavaChain puts each call on a line, and renders the receiver alone with no call', () => {
  assertEquals(`${new JavaChain({ receiver: 'a', calls: ['.b()', undefined, '.c()'] })}`, 'a\n  .b()\n  .c()')
  assertEquals(`${new JavaChain({ receiver: 'a', calls: [undefined] })}`, 'a')
})

Deno.test('JavaPathTemplate keeps each name of the path, and lists them', () => {
  const template = new JavaPathTemplate('/pets/{petId}/toys/{toy-id}')

  assertEquals(`${template}`, '"/pets/{petId}/toys/{toy-id}"')
  assertEquals(template.placeholders, ['petId', 'toy-id'])
  assertEquals(new JavaPathTemplate('/pets').placeholders, [])
})

Deno.test('a method identifier renders its return type before its name', () => {
  assertEquals(`${createMethod('getPet')}`, 'public void getPet')
  assertEquals(`${new JavaIdentifier({ name: 'getPet', type: 'method', typeName: 'Pet' })}`, 'public Pet getPet')
  assertEquals(
    `${new JavaIdentifier({ name: 'getPet', type: 'method', exported: false })}`,
    'void getPet'
  )
})
