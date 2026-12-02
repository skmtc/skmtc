import {
  goBuildTargets,
  goInitialisms,
  goKeywords,
  goPredeclared,
} from "@/src/keywords.ts";

/** One word of a name: letters with their capitals, letters of a script with no case, or digits. */
const WORD = /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lo}+|\p{Nd}+/gu;

/**
 * A name of the document, as Go writes it.
 *
 * Go has no keyword for visibility: a name that starts with a capital is
 * exported, and any other name is not. A name has no underscore, and an
 * initialism is in one case: `petId` is `PetID` or `petID`, and `api_url`
 * is `APIURL` or `apiURL`.
 *
 * The three forms are:
 *
 * - {@link toExported}: a type, a field, a method, a constant (`PetID`);
 * - {@link toUnexported}: a parameter, a variable (`petID`);
 * - {@link toFileName}: a file (`pet_id`).
 *
 * Each form is a valid Go name for any text. Two texts can give one name
 * (`user-id` and `user_id`): a {@link import('@/src/GoNameScope.ts').GoNameScope}
 * makes the names of one list unique.
 */
export class GoName {
  words: string[];

  constructor(text: string) {
    this.words = text.match(WORD) ?? [];
  }

  /**
   * The exported form: `PetID`. A name that would start with a digit, or
   * with a letter of a script that has no capitals, starts with `X`:
   * an exported name starts with a capital letter. A text with no letter and no digit gives `X`.
   */
  toExported(): string {
    const name = this.words.map((word) => new GoWord(word).toTitle()).join("");

    return /^\p{Lu}/u.test(name) ? name : `X${name}`;
  }

  /**
   * The unexported form: `petID`. A keyword and a name that Go declares
   * itself get a trailing underscore (`type_`, `string_`). A name that
   * would start with a digit starts with an underscore. A text with no
   * letter and no digit gives `x`: `_` alone is the blank name of Go,
   * which code cannot read.
   */
  toUnexported(): string {
    const [first = "", ...rest] = this.words;

    const name = [
      new GoWord(first).toLower(),
      ...rest.map((word) => new GoWord(word).toTitle()),
    ].join("");

    if (goKeywords.has(name) || goPredeclared.has(name)) {
      return `${name}_`;
    }

    if (name === "") {
      return "x";
    }

    return /^[\p{Ll}\p{Lo}]/u.test(name) ? name : `_${name}`;
  }

  /**
   * The form of a file name: `pet_id`. Go file names are in lower case,
   * with underscores between the words.
   *
   * `go build` reads the last word of a file name as a rule:
   * `maintenance_windows.go` is built on Windows only, and `pet_test.go`
   * is a test. Such a name gets the word `file` after it:
   * `maintenance_windows_file`. A name of one word has no rule.
   */
  toFileName(): string {
    const words = this.words.map((word) => new GoWord(word).toLower());
    const last = words.at(-1) ?? "";

    const isRule = words.length > 1 &&
      (goBuildTargets.has(last) || last === "test");

    const name = [...words, ...(isRule ? ["file"] : [])].join("_");

    return name === "" ? "x" : name;
  }
}

/** A character that a change of case can add, and that a Go name cannot have. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu;

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot, which
 * Go refuses in a name. So each form leaves out what is not a letter or a
 * digit.
 */
class GoWord {
  text: string;

  constructor(text: string) {
    this.text = text;
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, "");
  }

  /** The word as a part of a name: an initialism in capitals, or a capital and lower case. */
  toTitle(): string {
    const upper = this.text.toUpperCase();
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = "", ...rest] = Array.from(this.text);

    return goInitialisms.has(upper)
      ? upper
      : `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, "")}${
        new GoWord(rest.join("")).toLower()
      }`;
  }
}
