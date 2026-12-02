import { assertEquals, assertThrows } from "@std/assert";
import { GoBlock } from "@/src/GoBlock.ts";
import { GoComment } from "@/src/GoComment.ts";
import { GoConstant, GoConstBlock } from "@/src/GoConstBlock.ts";
import {
  GoFunctionValue,
  GoParameter,
  GoResults,
} from "@/src/GoFunctionValue.ts";
import { GoIf } from "@/src/GoIf.ts";
import { GoIndented } from "@/src/GoIndented.ts";
import { GoList } from "@/src/GoList.ts";
import { GoMethodSet } from "@/src/GoMethodSet.ts";
import { GoPathFormat } from "@/src/GoPathFormat.ts";
import { GoPointer } from "@/src/GoPointer.ts";
import {
  GoField,
  GoOmitTag,
  GoStruct,
  GoTag,
  GoTags,
  isJsonTagName,
} from "@/src/GoStruct.ts";

Deno.test("GoList leaves out an absent item and keeps a falsy value", () => {
  assertEquals(
    `${GoList.toArguments(["a", undefined, null, 0, ""])}`,
    "a, 0, ",
  );
  assertEquals(`${GoList.toParagraphs(["a", "b"])}`, "a\n\nb");
});

Deno.test("GoIndented puts a tab before each line and leaves an empty line empty", () => {
  assertEquals(`${new GoIndented("a\n\nb")}`, "\ta\n\n\tb");
});

Deno.test("GoBlock renders braces, and {} for no statements", () => {
  assertEquals(
    `${new GoBlock(["a := 1", undefined, "return a"])}`,
    "{\n\ta := 1\n\n\treturn a\n}",
  );
  assertEquals(`${new GoBlock([undefined])}`, "{}");
});

Deno.test("GoBlock reads its statements when it renders", () => {
  // The trap: an Index gets its members after its constructor ran. A block
  // that copied the array would render `{}`.
  const statements: string[] = [];
  const block = new GoBlock(statements);

  statements.push("return nil");

  assertEquals(`${block}`, "{\n\treturn nil\n}");
});

Deno.test("GoComment renders each line as a comment, and nothing for no text", () => {
  assertEquals(
    `${new GoComment("A pet.\n\nIt has an owner. ")}`,
    "// A pet.\n//\n// It has an owner.\n",
  );
  assertEquals(`${new GoComment(undefined)}`, "");
  assertEquals(`${new GoComment("  ")}`, "");
});

Deno.test("GoComment leaves out the two characters that Go refuses in a file", () => {
  assertEquals(`${new GoComment("A\uFEFF pet\0.")}`, "// A pet.\n");
  // Text that is empty with those two left out renders nothing.
  assertEquals(`${new GoComment("\0 \0")}`, "");
});

Deno.test("GoPointer writes the star only for a pointer", () => {
  assertEquals(
    `${new GoPointer({ type: "string", pointer: true })}`,
    "*string",
  );
  assertEquals(
    `${new GoPointer({ type: "string", pointer: false })}`,
    "string",
  );
});

Deno.test("GoStruct renders its fields with their comments and tags", () => {
  const struct = new GoStruct([
    new GoField({
      name: "ID",
      type: "int64",
      tags: [new GoTag({ key: "json", name: "id" })],
    }),
    new GoField({
      name: "Name",
      type: "*string",
      description: "The name of the pet.",
      tags: [
        new GoTag({ key: "json", name: "name", options: ["omitzero"] }),
        new GoOmitTag({ key: "url" }),
      ],
    }),
    new GoField({ name: "Extra", type: "any" }),
  ]);

  assertEquals(
    `${struct}`,
    `struct {
	ID int64 \`json:"id"\`
	// The name of the pet.
	Name *string \`json:"name,omitzero" url:"-"\`
	Extra any
}`,
  );
});

Deno.test("GoTag writes the name - so that the field is not left out", () => {
  // The trap: `json:"-"` leaves the field out of the JSON.
  assertEquals(`${new GoTag({ key: "json", name: "-" })}`, 'json:"-,"');
  assertEquals(
    `${new GoTag({ key: "json", name: "-", options: ["omitzero"] })}`,
    'json:"-,omitzero"',
  );
});

Deno.test("GoOmitTag leaves the field out, with no name and no option", () => {
  // The trap: `-,omitempty` is a field named `-`, and its value is sent.
  assertEquals(`${new GoOmitTag({ key: "url" })}`, 'url:"-"');
});

Deno.test("isJsonTagName is the rule of encoding/json for a tag name", () => {
  // For each of these, encoding/json would use the Go name of the field.
  for (
    const name of [
      "",
      "a'b",
      "temp\u00B0C",
      "a\tb",
      "\u0E0A\u0E37\u0E48\u0E2D",
      "a\uFEFFb",
    ]
  ) {
    assertEquals(isJsonTagName(name), false);
  }

  for (
    const name of [
      "\u540D\u524D",
      "gr\u00F6\u00DFe",
      "$ref",
      "odata.type",
      "a b",
      "@type",
      "x-y_z",
      "-",
    ]
  ) {
    assertEquals(isJsonTagName(name), true);
  }

  // GoTag does not make this check: the name only has to fit in the tag.
  assertEquals(`${new GoTag({ key: "json", name: "a'b" })}`, `json:"a'b"`);
});

Deno.test("GoTag refuses a name that the tag cannot hold", () => {
  // encoding/json would read `a,b` as the name `a` with the option `b`.
  for (const name of ["a,b", 'a"b', "a\\b", "a`b"]) {
    assertThrows(
      () => new GoTag({ key: "json", name }),
      Error,
      "cannot be in a",
    );
  }
});

Deno.test("GoTags renders nothing for a field with no tags", () => {
  assertEquals(`${new GoTags([])}`, "");
  assertEquals(
    `${new GoTags([new GoTag({ key: "json", name: "id" })])}`,
    ' `json:"id"`',
  );
});

Deno.test("GoFunctionValue renders parameters, results and the body", () => {
  const value = new GoFunctionValue({
    parameters: [
      new GoParameter({ name: "ctx", type: "context.Context" }),
      undefined,
      new GoParameter({ name: "petID", type: "int64" }),
    ],
    results: ["*Pet", "error"],
    statements: ["return nil, nil"],
  });

  assertEquals(
    `${value}`,
    "(ctx context.Context, petID int64) (*Pet, error) {\n\treturn nil, nil\n}",
  );
});

Deno.test("GoResults writes one result with no parentheses, and nothing for none", () => {
  assertEquals(`${new GoResults(["error"])}`, " error");
  assertEquals(`${new GoResults([])}`, "");
});

Deno.test("GoIf renders the condition and its block", () => {
  assertEquals(
    `${new GoIf({ condition: "err != nil", statements: ["return nil, err"] })}`,
    "if err != nil {\n\treturn nil, err\n}",
  );
});

Deno.test("GoConstBlock renders a comment and one constant on each line", () => {
  const block = new GoConstBlock({
    description: "The values of PetStatus.",
    constants: [
      new GoConstant({
        name: "PetStatusSold",
        type: "PetStatus",
        value: '"sold"',
      }),
      new GoConstant({
        name: "PetStatusFree",
        type: "PetStatus",
        value: '"free"',
      }),
    ],
  });

  assertEquals(
    `${block}`,
    `// The values of PetStatus.
const (
	PetStatusSold PetStatus = "sold"
	PetStatusFree PetStatus = "free"
)`,
  );
});

Deno.test("GoMethodSet reads its methods when it renders", () => {
  const methods: string[] = [];
  const methodSet = new GoMethodSet({ underlying: "service", methods });

  assertEquals(`${methodSet}`, "service");

  methods.push("func (s *PetsService) Get() {}");

  assertEquals(`${methodSet}`, "service\n\nfunc (s *PetsService) Get() {}");
});

Deno.test("GoPathFormat writes a path as a format string, with its placeholders in order", () => {
  const format = new GoPathFormat("/pets/{petId}/toys/{toy-id}");

  assertEquals(`${format}`, '"pets/%v/toys/%v"');
  assertEquals(format.placeholders, ["petId", "toy-id"]);
});

Deno.test("GoPathFormat keeps a percent sign of the path as text", () => {
  assertEquals(
    `${new GoPathFormat("/discount/50%/{id}")}`,
    '"discount/50%%/%v"',
  );
});
