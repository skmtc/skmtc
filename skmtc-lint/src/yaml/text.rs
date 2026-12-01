//! Byte offsets in a YAML document to the lines and UTF-16 columns Spectral
//! reports.
//!
//! The loader drops a byte order mark, but the line map is made from the
//! text with it. So with one, every position is a character early.
//!
//! In part translated from `@stoplight/yaml`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use crate::lint::Position;

const STEP: usize = 4096;

/// How byte offsets become UTF-16 offsets.
#[derive(Debug)]
enum Offsets {
    /// They are the same.
    Ascii,
    /// All characters that are not ASCII, when there are few. The input is
    /// not needed.
    Few(Vec<Wide>),
    /// The UTF-16 offset at every `STEP`-th byte or so of the input.
    Marks(Vec<(usize, i32)>),
}

/// A character that is not ASCII.
#[derive(Debug)]
struct Wide {
    byte: usize,
    utf16: i32,
    byte_length: usize,
    utf16_length: i32,
}

impl Offsets {
    fn new(text: &str) -> Offsets {
        if text.is_ascii() {
            return Offsets::Ascii;
        }
        // Where they are few, they take much less room than the input.
        let most = text.len() / (8 * size_of::<Wide>());
        let mut few = Vec::new();
        let mut utf16 = 0;
        for (byte, c) in text.char_indices() {
            let utf16_length = c.len_utf16() as i32;
            if !c.is_ascii() {
                if few.len() >= most {
                    return Offsets::Marks(marks(text));
                }
                few.push(Wide { byte, utf16, byte_length: c.len_utf8(), utf16_length });
            }
            utf16 += utf16_length;
        }
        Offsets::Few(few)
    }
}

#[derive(Debug)]
pub struct YamlText {
    /// The document, with the line break the loader adds if it has none at
    /// its end.
    source: String,
    bom_length: usize,
    /// The input's length without an added line break.
    length: usize,
    offsets: Offsets,
    /// `computeLineMap`: where each line after the first starts, and one
    /// past the end.
    line_map: Vec<i32>,
}

impl YamlText {
    pub fn new(mut source: String) -> YamlText {
        let mut line_map = Vec::with_capacity(1 + source.bytes().filter(|&b| b == b'\n').count());
        let mut utf16 = 0;
        for c in source.chars() {
            utf16 += c.len_utf16() as i32;
            if c == '\n' {
                line_map.push(utf16);
            }
        }
        line_map.push(utf16 + 1);
        let bom_length = if source.starts_with('\u{FEFF}') { '\u{FEFF}'.len_utf8() } else { 0 };
        let length = source.len() - bom_length;
        if length > 0 && !source.ends_with(['\n', '\r']) {
            source.reserve_exact(1);
            source.push('\n');
        }
        let offsets = Offsets::new(&source[bom_length..]);
        YamlText { source, bom_length, length, offsets, line_map }
    }

    /// What the loader reads.
    pub fn input(&self) -> &str {
        &self.source[self.bom_length..]
    }

    pub fn length(&self) -> usize {
        self.length
    }

    pub fn has_bom(&self) -> bool {
        self.bom_length > 0
    }

    /// Lets go of the input if positions can be told without it.
    pub fn without_input(mut self) -> YamlText {
        if !matches!(self.offsets, Offsets::Marks(_)) {
            self.source = String::new();
            self.bom_length = 0;
        }
        self
    }

    /// The UTF-16 offset of a byte offset. One inside a character, or
    /// outside the text, is where the original would have it.
    fn utf16(&self, offset: i32) -> i32 {
        let Ok(bytes) = usize::try_from(offset) else { return offset };
        let end = bytes.min(self.length);
        let past_end = (bytes - end) as i32;
        match &self.offsets {
            Offsets::Ascii => offset,
            Offsets::Few(few) => few_utf16(few, end) + past_end,
            Offsets::Marks(marks) => self.marked_utf16(marks, end) + past_end,
        }
    }

    fn marked_utf16(&self, marks: &[(usize, i32)], end: usize) -> i32 {
        let text = &self.source[self.bom_length..self.bom_length + self.length];
        let mut boundary = end;
        while !text.is_char_boundary(boundary) {
            boundary -= 1;
        }
        // The low half of a surrogate pair is an offset of its own.
        let within = match text[boundary..].chars().next() {
            Some(c) if c.len_utf16() == 2 && end > boundary + 1 => 1,
            _ => 0,
        };
        let i = marks.partition_point(|(byte, _)| *byte <= boundary) - 1;
        let (byte, utf16) = marks[i];
        utf16 + text[byte..boundary].encode_utf16().count() as i32 + within
    }

    pub fn position(&self, offset: i32) -> Position {
        let utf16 = self.utf16(offset);
        let line = self.line_map.partition_point(|start| *start <= utf16);
        let line_start = if line == 0 { 0 } else { self.line_map[line - 1] };
        Position { line: line as u32, character: utf16 - line_start }
    }

    /// A column as the loader counts it.
    pub fn column(&self, position: i32, line_start: i32) -> i32 {
        self.utf16(position) - self.utf16(line_start)
    }

    /// `getLineLength`.
    pub fn line_length(&self, line: usize) -> i32 {
        let start = if line == 0 { 0 } else { self.line_map.get(line - 1).copied().unwrap_or(0) };
        self.line_map.get(line).map_or(0, |end| (end - start - 1).max(0))
    }
}

fn few_utf16(few: &[Wide], end: usize) -> i32 {
    let before = few.partition_point(|wide| wide.byte <= end);
    let Some(last) = before.checked_sub(1).map(|i| &few[i]) else { return end as i32 };
    match end - last.byte {
        // The low half of a surrogate pair is an offset of its own.
        within if within < last.byte_length => last.utf16 + i32::from(last.utf16_length == 2 && within > 1),
        within => last.utf16 + last.utf16_length + (within - last.byte_length) as i32,
    }
}

fn marks(text: &str) -> Vec<(usize, i32)> {
    let mut marks = vec![(0, 0)];
    let mut utf16 = 0;
    let mut next = STEP;
    for (byte, c) in text.char_indices() {
        if byte >= next {
            marks.push((byte, utf16));
            next = byte + STEP;
        }
        utf16 += c.len_utf16() as i32;
    }
    marks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offsets_are_the_same_with_few_characters_kept_and_with_marks() {
        let line = "é: 😀x\r\n\u{FEFF}z—\n\u{10FFFF}";
        for (before, after) in [("", ""), ("ab", "cd"), ("\u{FEFF}", "\n"), ("é", "é")] {
            let source = format!("{before}{line}{}{line}{after}", "plain: text\n".repeat(600));
            let few = YamlText::new(source.clone());
            assert!(matches!(few.offsets, Offsets::Few(_)));
            let marked = YamlText { offsets: Offsets::Marks(marks(few.input())), ..YamlText::new(source.clone()) };
            let few = few.without_input();
            assert!(few.source.is_empty() && !marked.source.is_empty());
            for offset in -3..source.len() as i32 + 5 {
                assert_eq!(few.utf16(offset), marked.utf16(offset), "{offset}");
                assert_eq!(few.position(offset), marked.position(offset), "{offset}");
            }
        }
    }

    #[test]
    fn a_text_of_many_wide_characters_is_kept() {
        let text = YamlText::new("é: 中文\n".repeat(1000)).without_input();
        assert!(matches!(text.offsets, Offsets::Marks(_)) && !text.source.is_empty());
    }
}
