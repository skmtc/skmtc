# The edge case census

The census runs two checks on each document of a set of real API documents:

- the parse of `@skmtc/core`, from the source of this checkout
- the rules of `skmtc:edge-cases`, with the installed `skmtc lint`

Then it compares the two. Use it to find the edge cases that the list
(`deno/cake-shop/edge-cases.json`) does not have yet, and to count the
documents for each case.

## Run it

From this folder:

```bash
deno run -A run.ts <folder>...
deno run -A analyze.ts 500 > report-<date>.txt
```

`run.ts` reads each JSON or YAML file in the folders and writes one line for
each document to `results.jsonl`. It skips a document that is already in
that file. Delete the file to start again. Git does not track the results
files.

For the APIs of skmtc-hub, sign in with `skmtc login` and run:

```bash
deno run -A run-hub.ts
deno run -A analyze.ts 500 results-hub.jsonl > report-hub-<date>.txt
```

`run-hub.ts` reads the latest revision of each public API from
`api.skmtc.dev`, four at a time, and writes to `results-hub.jsonl`. It keeps
a document on disk only while it checks it. It waits and tries again after
an answer of 429 or 5xx, and stops when 20 documents in a row are not read.
A number as the first argument is the most APIs to check.

`analyze.ts` reads a results file and prints three parts:

1. The groups of the issues that core reports. A group is one level, one
   issue type and one message, with its names and numbers removed. Each
   group has the count of documents, the count of sites, and the part of the
   sites that a lint finding covers.
2. The count of documents and sites for each lint rule.
3. The count of documents that core did not parse, and the first 12 of
   them. Each has the end of its error, with no path of the machine.

## How to read a group

A group with many documents and a low cover is an edge case that no rule
finds. It is a candidate for the list.

The cover is an estimate. A lint finding covers an issue when one of the
two places contains the other. It can be too low and too high:

- Core reports some issues at the place that uses a schema. The rules
  report at the place where the schema is written. Such an issue has no
  cover.
- For a Swagger 2.0 document, core's places are in the converted document,
  and the places of the lint are in the original. Almost no issue of such
  a document has a cover, and this lowers the cover of each group.
- A finding of a rule for another problem can be at the same place. For
  example, `skmtc-callbacks` covers some security scheme errors. The two
  rules that a group names show this.

## The run of 2027-01-01

`report-2027-01-01.txt` is the result for 1,575 documents: each `.json` file
in the `specs` folders of the harvest (`harvest-data/aggregators/*/specs`).
The run used core at `88a39dc95` and `skmtc lint` of CLI 0.27.0. It took
about 3 minutes.

- 395 documents have no issue. 1,360 have no error.
- 215 documents have an error, where core removes a part.
- 34 documents have an `allOf` whose members do not merge.

Most of these documents are from documentation sites. Large documents from
one vendor, where `allOf` conflicts are common, are few.

## The run of 2027-01-01 on skmtc-hub

`report-hub-2027-01-01.txt` is the result for the latest revision of each of
the 17,584 public APIs of skmtc-hub, with the same core and CLI. The run took
about 75 minutes with 8 documents at a time.

- 6,694 documents have no issue. 15,547 have no error.
- 1,761 documents have an error. 276 more stop before the parse, most of
  them in the step that converts the document to OpenAPI 3.

The documents with an error, by the cause of the error. A document with two
causes is in two rows.

| Documents | Cause |
| --- | --- |
| 422 | An operation names a security scheme that is not defined, or that did not parse |
| 366 | A `$ref` names nothing, or points outside the document |
| 329 | An empty `allOf`, `anyOf` or `oneOf` |
| 310 | A schema with `not` |
| 231 | An `allOf` whose members do not merge |
| 194 | A value that is not a schema where a schema belongs. Core reports the error of JavaScript |
| 158 | A keyword with a value of the wrong type |
| 66 | A `$ref` to the wrong kind of component |

In this run, a document that did not parse has only the end of its error
text, without the message. `check.ts` now keeps the start. For 2 of the
276, the time limit of 120 seconds stopped the parse.
