import { assertEquals } from '@std/assert'
import { JavaAnnotation, JavaAnnotations, JavaElementArray, JavaElementValue } from '@/src/JavaAnnotation.ts'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaChain } from '@/src/JavaChain.ts'
import { JavaClass } from '@/src/JavaClass.ts'
import { JavaCompactConstructor, JavaConstructor } from '@/src/JavaConstructor.ts'
import { JavaClause } from '@/src/JavaClause.ts'
import { JavaDoc, JavaDocParam, JavaDocText } from '@/src/JavaDoc.ts'
import { JavaEnum, JavaEnumConstant } from '@/src/JavaEnum.ts'
import { JavaField } from '@/src/JavaField.ts'
import { JavaIndented } from '@/src/JavaIndented.ts'
import { JavaList } from '@/src/JavaList.ts'
import { JavaMethod, JavaParameter } from '@/src/JavaMethod.ts'
import { JavaPathTemplate } from '@/src/JavaPathTemplate.ts'
import { JavaComponent, JavaRecord } from '@/src/JavaRecord.ts'
import { JavaSealedInterface } from '@/src/JavaSealedInterface.ts'
import { JavaAssignment, JavaNew, JavaReturn } from '@/src/JavaStatement.ts'
import { JavaStringLiteral } from '@/src/JavaStringLiteral.ts'
import { JavaMember } from '@/src/JavaTypeName.ts'

Deno.test('JavaList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${JavaList.toArguments(['a', undefined, 0, null, false, ''])}`, 'a, 0, false, ')
  assertEquals(`${JavaList.toCommaLines(['a', 'b'])}`, 'a,\nb')
  assertEquals(`${JavaList.toLines(['a', 'b'])}`, 'a\nb')
  assertEquals(`${JavaList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
})

Deno.test('JavaIndented puts two spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new JavaIndented('a\n\nb')}`, '  a\n\n  b')
})

Deno.test('JavaBlock renders braces, and {} for no items', () => {
  assertEquals(`${new JavaBlock(['a;', 'b;'])}`, '{\n  a;\n\n  b;\n}')
  assertEquals(`${JavaBlock.toLines(['a;', 'b;'])}`, '{\n  a;\n  b;\n}')
  assertEquals(`${new JavaBlock([undefined, []])}`, '{}')
})

Deno.test('JavaBlock reads its items when it renders, and each item of a list', () => {
  const methods: string[] = []
  const block = new JavaBlock(['field;', methods])

  methods.push('first();', 'second();')

  assertEquals(`${block}`, '{\n  field;\n\n  first();\n\n  second();\n}')
})

Deno.test('JavaDoc renders a doc comment, and nothing for no text', () => {
  assertEquals(`${new JavaDoc({ text: 'An order.' })}`, '/**\n * An order.\n */\n')
  assertEquals(`${new JavaDoc({ text: 'One.\n\nTwo.' })}`, '/**\n * One.\n *\n * Two.\n */\n')
  assertEquals(`${new JavaDoc({ text: undefined })}`, '')
  assertEquals(`${new JavaDoc({ text: '  ' })}`, '')
  assertEquals(`${new JavaDoc()}`, '')
})

Deno.test('JavaDoc describes each component that has a description', () => {
  const doc = new JavaDoc({
    text: 'An order.',
    params: [
      new JavaDocParam({ name: 'id', text: 'The id of the order.' }),
      new JavaDocParam({ name: 'notes', text: undefined }),
      undefined
    ]
  })

  assertEquals(`${doc}`, '/**\n * An order.\n *\n * @param id The id of the order.\n */\n')

  // A comment with parameters only has no blank line first.
  assertEquals(
    `${new JavaDoc({ params: [new JavaDocParam({ name: 'id', text: 'The id.' })] })}`,
    '/**\n * @param id The id.\n */\n'
  )
})

Deno.test('JavaDoc starts each later paragraph with <p>, and says what a method returns', () => {
  const doc = new JavaDoc({
    text: 'Find a pet.',
    paragraphs: ['GET /pets/{petId}', undefined, '  '],
    params: [new JavaDocParam({ name: 'petId', text: 'The id.' })],
    returns: 'The <pet>.'
  })

  assertEquals(
    `${doc}`,
    '/**\n * Find a pet.\n *\n * <p>GET /pets/{petId}\n *\n * @param petId The id.\n * @return The &lt;pet&gt;.\n */\n'
  )

  // A part with no text leaves no line.
  assertEquals(`${new JavaDoc({ returns: 'The pet.' })}`, '/**\n * @return The pet.\n */\n')
  assertEquals(`${new JavaDoc({ paragraphs: ['Only.'], returns: undefined })}`, '/**\n * <p>Only.\n */\n')
})

Deno.test('JavaClause lists types after its keyword, and renders nothing for none', () => {
  assertEquals(`${new JavaClause({ keyword: 'throws', types: ['IOException', undefined, 'E'] })}`, ' throws IOException, E')
  assertEquals(`${new JavaClause({ keyword: 'implements', types: [] })}`, '')
})

Deno.test('JavaDocText keeps text from ending the comment or starting a tag', () => {
  assertEquals(`${new JavaDocText('ends */ here')}`, 'ends *&#47; here')
  assertEquals(`${new JavaDocText('@deprecated <b>&</b>')}`, '&#64;deprecated &lt;b&gt;&amp;&lt;/b&gt;')
  assertEquals(`${new JavaDocText('C:\\users')}`, 'C:&#92;users')
  assertEquals(`${new JavaDocText(undefined)}`, '')
})

Deno.test('JavaAnnotation renders with and without arguments', () => {
  assertEquals(`${new JavaAnnotation({ name: 'JsonValue' })}`, '@JsonValue')
  assertEquals(
    `${new JavaAnnotation({ name: 'JsonProperty', arguments: new JavaStringLiteral('id') })}`,
    '@JsonProperty("id")'
  )
  assertEquals(
    `${new JavaAnnotation({
      name: 'JsonIgnoreProperties',
      arguments: new JavaElementValue({ name: 'ignoreUnknown', value: true })
    })}`,
    '@JsonIgnoreProperties(ignoreUnknown = true)'
  )
  assertEquals(
    `${new JavaAnnotation({
      name: 'JsonInclude',
      arguments: new JavaMember({ owner: 'JsonInclude', name: 'Include.NON_NULL' })
    })}`,
    '@JsonInclude(JsonInclude.Include.NON_NULL)'
  )
  // The trap: `0` and `false` are arguments, and not the absent argument.
  assertEquals(`${new JavaAnnotation({ name: 'Min', arguments: 0 })}`, '@Min(0)')
})

Deno.test('JavaAnnotation takes several elements, and an element with several values', () => {
  assertEquals(
    `${new JavaAnnotation({
      name: 'JsonTypeInfo',
      arguments: JavaList.toArguments([
        new JavaElementValue({ name: 'property', value: new JavaStringLiteral('kind') }),
        new JavaElementValue({ name: 'names', value: new JavaElementArray(['"a"', undefined, '"b"']) })
      ])
    })}`,
    '@JsonTypeInfo(property = "kind", names = {"a", "b"})'
  )
})

Deno.test('JavaSealedInterface names each type that implements it', () => {
  assertEquals(
    `${new JavaSealedInterface({
      name: 'Pet',
      javadoc: new JavaDoc({ text: 'A pet.' }),
      annotations: ['@A'],
      permits: ['Cat', undefined, 'Dog'],
      members: ['record Unknown() implements Pet {}']
    })}`,
    `/**
 * A pet.
 */
@A
public sealed interface Pet permits Cat, Dog {
  record Unknown() implements Pet {}
}`
  )
})

Deno.test('JavaAnnotations puts its separator after each annotation, and renders nothing for none', () => {
  assertEquals(`${JavaAnnotations.toLines(['@A', undefined, '@B'])}`, '@A\n@B\n')
  assertEquals(`${JavaAnnotations.toInline(['@A', '@B'])}`, '@A @B ')
  assertEquals(`${JavaAnnotations.toLines([])}`, '')
})

Deno.test('JavaRecord renders the whole declaration of a record', () => {
  const record = new JavaRecord({
    name: 'Order',
    javadoc: new JavaDoc({ text: 'An order.' }),
    annotations: [new JavaAnnotation({ name: 'Valid' })],
    components: [
      new JavaComponent({ name: 'id', type: 'String', annotations: ['@JsonProperty("id")'] }),
      new JavaComponent({ name: 'total', type: 'Long' })
    ]
  })

  assertEquals(
    `${record}`,
    `/**
 * An order.
 */
@Valid
public record Order(
  @JsonProperty("id") String id,
  Long total
) {}`
  )
})

Deno.test('JavaRecord renders () for no component, and its members in the body', () => {
  assertEquals(`${new JavaRecord({ name: 'Empty', components: [] })}`, 'public record Empty() {}')

  const nestedTypes: string[] = []

  const record = new JavaRecord({
    name: 'Tags',
    components: ['List<String> value'],
    members: [
      new JavaCompactConstructor({ name: 'Tags', annotations: ['@JsonCreator'] }),
      nestedTypes
    ]
  })

  // A nested type that arrives after the record is made is in its body.
  nestedTypes.push('public record TagsItem() {}')

  assertEquals(
    `${record}`,
    `public record Tags(
  List<String> value
) {
  @JsonCreator
  public Tags {}

  public record TagsItem() {}
}`
  )
})

Deno.test('JavaEnum renders the whole declaration of an enum', () => {
  const javaEnum = new JavaEnum({
    name: 'OrderStatus',
    javadoc: new JavaDoc({ text: 'The status.' }),
    constants: [
      new JavaEnumConstant({ name: 'PENDING', annotations: ['@JsonProperty("pending")'] }),
      new JavaEnumConstant({ name: 'UNDEFINED' })
    ]
  })

  assertEquals(
    `${javaEnum}`,
    `/**
 * The status.
 */
public enum OrderStatus {
  @JsonProperty("pending") PENDING,
  UNDEFINED
}`
  )
})

Deno.test('JavaClass renders a field, a constructor and each method', () => {
  const methods: JavaMethod[] = []

  const javaClass = new JavaClass({
    name: 'PetsService',
    javadoc: new JavaDoc({ text: 'The pets.' }),
    members: [
      new JavaField({ name: 'client', type: 'ApiClient' }),
      new JavaConstructor({
        name: 'PetsService',
        parameters: [new JavaParameter({ name: 'client', type: 'ApiClient' })],
        statements: [new JavaAssignment({ field: 'client', value: 'client' })]
      }),
      methods
    ]
  })

  // A method that arrives after the class is made is in its body.
  methods.push(
    new JavaMethod({
      name: 'store',
      returnType: 'StoreService',
      statements: [new JavaReturn(new JavaNew({ type: 'StoreService', arguments: ['client'] }))]
    })
  )

  assertEquals(
    `${javaClass}`,
    `/**
 * The pets.
 */
public final class PetsService {
  private final ApiClient client;

  public PetsService(ApiClient client) {
    this.client = client;
  }

  public StoreService store() {
    return new StoreService(client);
  }
}`
  )
})

Deno.test('JavaMethod renders its doc comment, its annotations and its head, and is void with no return type', () => {
  const method = new JavaMethod({
    name: 'deletePet',
    javadoc: new JavaDoc({ text: 'Deletes a pet.' }),
    annotations: [new JavaAnnotation({ name: 'Deprecated' }), undefined],
    parameters: [new JavaParameter({ name: 'petId', type: 'Long' }), undefined, 'String reason'],
    statements: ['first();', 'second();']
  })

  assertEquals(
    `${method}`,
    `/**
 * Deletes a pet.
 */
@Deprecated
public void deletePet(Long petId, String reason) {
  first();

  second();
}`
  )

  assertEquals(`${new JavaMethod({ name: 'ping', statements: [] })}`, 'public void ping() {}')

  assertEquals(
    `${new JavaMethod({ name: 'ping', exceptions: ['IOException', 'InterruptedException'], statements: [] })}`,
    'public void ping() throws IOException, InterruptedException {}'
  )
})

Deno.test('JavaRecord names the interfaces that it implements', () => {
  assertEquals(
    `${new JavaRecord({ name: 'Cat', components: [], interfaces: ['Pet', undefined] })}`,
    'public record Cat() implements Pet {}'
  )
})

Deno.test('JavaChain puts each call on a line two levels deeper, and renders the receiver alone with no call', () => {
  assertEquals(
    `${new JavaChain({ receiver: 'request', calls: ['.a()', undefined, '.b()'] })}`,
    'request\n    .a()\n    .b()'
  )
  assertEquals(`${new JavaChain({ receiver: 'request', calls: [undefined] })}`, 'request')
})

Deno.test('JavaPathTemplate keeps each name of the path, and lists them', () => {
  const template = new JavaPathTemplate('/pets/{petId}/toys/{toy-id}')

  assertEquals(`${template}`, '"/pets/{petId}/toys/{toy-id}"')
  assertEquals(template.placeholders, ['petId', 'toy-id'])
  assertEquals(new JavaPathTemplate('/pets').placeholders, [])
})
