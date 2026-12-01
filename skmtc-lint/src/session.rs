//! Linting one document, with the files and the ruleset it needs. The host
//! hands over the files that are `wanted` until there are none.

use std::collections::HashSet;

use crate::doc::{Document, ParseError};
use crate::files::Project;
use crate::lint::{self, LintResult, push_json_string};
use crate::ruleset::{Ruleset, RulesetProblem, RulesetReader};

pub struct Session {
    path: String,
    project: Project,
    ruleset: Option<RulesetReader>,
    /// What was last asked for the document, and for the ruleset.
    asked: (HashSet<String>, HashSet<String>),
}

/// A document that is ready to be linted.
pub struct Ready {
    pub doc: Document,
    pub ruleset: Ruleset,
    /// What is wrong with the ruleset.
    pub problems: Vec<RulesetProblem>,
}

impl Session {
    /// `path` is absolute, or nothing when no files are to be followed.
    pub fn new(path: &str, text: String) -> Result<Session, ParseError> {
        Ok(Session { path: path.to_string(), project: Project::new(path, text)?, ruleset: None, asked: Default::default() })
    }

    pub fn set_ruleset(&mut self, path: &str, text: String) {
        self.ruleset = Some(RulesetReader::new(path, text));
    }

    /// The files to add before asking again.
    pub fn wanted(&mut self) -> Vec<String> {
        let mut wanted = self.project.wanted();
        let for_ruleset = self.ruleset.as_ref().map(RulesetReader::wanted).unwrap_or_default();
        self.asked = (wanted.iter().cloned().collect(), for_ruleset.iter().cloned().collect());
        wanted.extend(for_ruleset.into_iter().filter(|path| !self.asked.0.contains(path)));
        wanted
    }

    /// Adds a file that was wanted, or why there is none.
    pub fn add(&mut self, path: &str, text: Result<String, String>) {
        let (for_document, for_ruleset) = &self.asked;
        if let Some(ruleset) = self.ruleset.as_mut().filter(|_| for_ruleset.contains(path)) {
            ruleset.add(path, text.clone());
        }
        if for_document.contains(path) {
            self.project.add(path, text);
        }
    }

    pub fn ready(self) -> Ready {
        let (ruleset, problems) = self.ruleset.map_or_else(Default::default, |reader| reader.finish(&self.path));
        Ready { doc: self.project.link(), ruleset, problems }
    }
}

impl Ready {
    pub fn lint(&self) -> Vec<LintResult> {
        lint::lint_with(&self.doc, &self.ruleset)
    }

    /// Results in the shape of `spectral lint -f json`.
    pub fn results_json(&self, results: &[LintResult]) -> String {
        let sources: Vec<&str> = self.doc.files.iter().map(|f| f.path.as_str()).collect();
        lint::to_json(results, &sources)
    }

    /// The files that were read, and everything there is to report:
    /// `{"files", "results", "ruleset"}`.
    pub fn outcome_json(&self) -> String {
        let mut out = String::from("{\"files\":[");
        for (i, file) in self.doc.files.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            push_json_string(&mut out, &file.path);
        }
        out.push_str("],\"results\":");
        out.push_str(&self.results_json(&self.lint()));
        out.push_str(",\"ruleset\":[");
        for (i, problem) in self.problems.iter().enumerate() {
            let RulesetProblem { file, message, severity, start, end } = problem;
            out.push_str(if i > 0 { ",{\"message\":" } else { "{\"message\":" });
            push_json_string(&mut out, message);
            out.push_str(&format!(
                ",\"severity\":{severity},\"range\":{{\"start\":{{\"line\":{},\"character\":{}}},\"end\":{{\"line\":{},\"character\":{}}}}},\"source\":",
                start.line, start.character, end.line, end.character
            ));
            push_json_string(&mut out, file);
            out.push('}');
        }
        out.push_str("]}");
        out
    }
}
