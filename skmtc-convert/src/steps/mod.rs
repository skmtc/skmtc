//! One module for each step between neighbor versions. Each has
//! `convert(document, notes)`: it changes the document in place, sets the
//! version field, and adds a note for each thing that it could not keep.

pub mod v2_0_to_v3_0;
pub mod v3_0_to_v2_0;
pub mod v3_0_to_v3_1;
pub mod v3_1_to_v3_0;
pub mod v3_1_to_v3_2;
pub mod v3_2_to_v3_1;
