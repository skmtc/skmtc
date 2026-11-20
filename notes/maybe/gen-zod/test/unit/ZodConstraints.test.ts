import { assertEquals } from "@std/assert";
import { nothing } from "@skmtc/core";
import { ZodConstraint } from "../../src/ZodConstraints.ts";
import { toGenerateContext } from "../helpers/toGenerateContext.ts";

Deno.test("ZodConstraint - with valid value", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "min",
    value: 5,
  });

  assertEquals(constraint.toString(), ".min(5)");
});

Deno.test("ZodConstraint.from - a schema with no limit gives nothing, which renders as an empty string", () => {
  const constraint = ZodConstraint.from({
    context: toGenerateContext(),
    name: "min",
    value: nothing,
  });

  assertEquals(constraint, nothing);
  assertEquals(`${constraint}`, "");
});

Deno.test("ZodConstraint.from - 0 is a limit", () => {
  const constraint = ZodConstraint.from({
    context: toGenerateContext(),
    name: "gte",
    value: 0,
  });

  assertEquals(`${constraint}`, ".gte(0)");
});

Deno.test("ZodConstraint - with zero value", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "gte",
    value: 0,
  });

  assertEquals(constraint.toString(), ".gte(0)");
});

Deno.test("ZodConstraint - gt (greater than)", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "gt",
    value: 5,
  });

  assertEquals(constraint.toString(), ".gt(5)");
});

Deno.test("ZodConstraint - gte (greater than or equal)", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "gte",
    value: 5,
  });

  assertEquals(constraint.toString(), ".gte(5)");
});

Deno.test("ZodConstraint - lt (less than)", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "lt",
    value: 100,
  });

  assertEquals(constraint.toString(), ".lt(100)");
});

Deno.test("ZodConstraint - lte (less than or equal)", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "lte",
    value: 100,
  });

  assertEquals(constraint.toString(), ".lte(100)");
});

Deno.test("ZodConstraint - min (minimum)", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "min",
    value: 5,
  });

  assertEquals(constraint.toString(), ".min(5)");
});

Deno.test("ZodConstraint - max (maximum)", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "max",
    value: 100,
  });

  assertEquals(constraint.toString(), ".max(100)");
});

Deno.test("ZodConstraint - multipleOf", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "multipleOf",
    value: 10,
  });

  assertEquals(constraint.toString(), ".multipleOf(10)");
});

Deno.test("ZodConstraint - with decimal value", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "multipleOf",
    value: 0.5,
  });

  assertEquals(constraint.toString(), ".multipleOf(0.5)");
});

Deno.test("ZodConstraint - with negative value", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "gt",
    value: -10,
  });

  assertEquals(constraint.toString(), ".gt(-10)");
});

Deno.test("ZodConstraint - with large number", () => {
  const constraint = new ZodConstraint({
    context: toGenerateContext(),
    name: "lte",
    value: 999999,
  });

  assertEquals(constraint.toString(), ".lte(999999)");
});
