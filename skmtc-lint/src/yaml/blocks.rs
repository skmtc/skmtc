//! Lists and text that grow without moving what they have.
//!
//! A `Vec` is copied when it grows, so at that moment it takes twice its
//! size. The room of the old copy can be used again, but wasm memory never
//! gets smaller, and what a large document's lists leave behind is too small
//! for their next copies.

use std::ops::{Index, IndexMut};

const SIZE: usize = 4096;

#[derive(Debug)]
pub struct Blocks<T> {
    blocks: Vec<Vec<T>>,
    len: usize,
}

impl<T> Default for Blocks<T> {
    fn default() -> Blocks<T> {
        Blocks { blocks: Vec::new(), len: 0 }
    }
}

impl<T> Blocks<T> {
    pub fn len(&self) -> usize {
        self.len
    }

    pub fn push(&mut self, value: T) {
        if self.len.is_multiple_of(SIZE) {
            self.blocks.push(Vec::with_capacity(SIZE));
        }
        if let Some(last) = self.blocks.last_mut() {
            last.push(value);
        }
        self.len += 1;
    }

    pub fn iter(&self) -> impl Iterator<Item = &T> {
        self.blocks.iter().flatten()
    }

    pub fn block_count(&self) -> usize {
        self.blocks.len()
    }

    /// The block an item is in.
    pub fn block_of(i: usize) -> usize {
        i / SIZE
    }

    /// Frees a block, whose items must not be read again.
    pub fn let_go(&mut self, block: usize) {
        self.blocks[block] = Vec::new();
    }

    pub fn into_vec(self) -> Vec<T> {
        let mut list = Vec::with_capacity(self.len);
        // Each block is freed when it has been moved.
        for block in self.blocks {
            list.extend(block);
        }
        list
    }
}

impl<T> Extend<T> for Blocks<T> {
    fn extend<I: IntoIterator<Item = T>>(&mut self, items: I) {
        for item in items {
            self.push(item);
        }
    }
}

impl<T> Index<usize> for Blocks<T> {
    type Output = T;

    fn index(&self, i: usize) -> &T {
        &self.blocks[i / SIZE][i % SIZE]
    }
}

impl<T> IndexMut<usize> for Blocks<T> {
    fn index_mut(&mut self, i: usize) -> &mut T {
        &mut self.blocks[i / SIZE][i % SIZE]
    }
}

const TEXT_SIZE: usize = 64 * 1024;

/// Text that is only added to.
#[derive(Default)]
pub struct TextBlocks {
    blocks: Vec<String>,
    len: usize,
}

impl TextBlocks {
    pub fn len(&self) -> usize {
        self.len
    }

    pub fn push(&mut self, text: &str) {
        self.len += text.len();
        match self.blocks.last_mut() {
            Some(last) if last.capacity() - last.len() >= text.len() => last.push_str(text),
            _ => {
                let mut block = String::with_capacity(TEXT_SIZE.max(text.len()));
                block.push_str(text);
                self.blocks.push(block);
            }
        }
    }

    pub fn into_string(self) -> String {
        let mut text = String::with_capacity(self.len);
        for block in self.blocks {
            text.push_str(&block);
        }
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_list_of_several_blocks_keeps_its_order() {
        let mut list = Blocks::default();
        for i in 0..SIZE * 2 + 3 {
            assert_eq!(list.len(), i);
            list.push(i);
        }
        list[SIZE] = 7;
        assert_eq!((list[0], list[SIZE - 1], list[SIZE], list[SIZE * 2 + 2]), (0, SIZE - 1, 7, SIZE * 2 + 2));
        assert_eq!((list.iter().count(), list.block_count()), (list.len(), 3));
        let list = list.into_vec();
        assert_eq!((list.len(), list[SIZE], list[SIZE + 1]), (SIZE * 2 + 3, 7, SIZE + 1));
    }

    #[test]
    fn other_blocks_stay_when_one_is_let_go_of() {
        let mut list = Blocks::default();
        list.extend(0..SIZE * 3);
        list.let_go(1);
        assert_eq!((list[0], list[SIZE * 2], list.len()), (0, SIZE * 2, SIZE * 3));
        list.push(5);
        assert_eq!(list[SIZE * 3], 5);
    }

    #[test]
    fn text_of_several_blocks_keeps_its_order() {
        let pieces = ["é".repeat(TEXT_SIZE / 3), "a".repeat(TEXT_SIZE * 2), String::new(), "b".repeat(9)];
        let mut text = TextBlocks::default();
        pieces.iter().for_each(|piece| text.push(piece));
        assert_eq!(text.len(), pieces.concat().len());
        assert_eq!(text.into_string(), pieces.concat());
    }
}
