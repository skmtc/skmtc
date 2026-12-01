//! Results grouped by rule, with a few of each. A document can have hundreds
//! of thousands of results, such as one for each tab it is indented with. All
//! of them are more than a host can hold as JSON, or a reader can read.

use crate::lint::{LintResult, push_json_string, push_result_json};

/// Which results of a rule to give.
pub struct Page<'a> {
    /// The only rule to report; all of them when empty.
    pub rule: &'a str,
    pub offset: usize,
    pub limit: usize,
}

/// The results of one rule with one severity. The parser has both errors and
/// warnings.
struct Group<'r> {
    code: &'static str,
    severity: u8,
    results: Vec<&'r LintResult>,
}

/// How many results there are of each severity, and for each rule how many,
/// and the page of them. The most severe rules come first, then those with
/// the most results.
pub fn to_json(results: &[LintResult], page: &Page) -> String {
    let count = |severity: u8| results.iter().filter(|r| r.severity == severity).count();
    let mut out = format!("{{\"counts\":{{\"error\":{},\"warn\":{},\"info\":{},\"hint\":{}}},\"rules\":[", count(0), count(1), count(2), count(3));
    for (i, group) in groups(results, page.rule).iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("{\"code\":");
        push_json_string(&mut out, group.code);
        out.push_str(&format!(",\"severity\":{},\"count\":{},\"problems\":[", group.severity, group.results.len()));
        for (i, result) in group.results.iter().skip(page.offset).take(page.limit).enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push('{');
            push_result_json(&mut out, result);
            out.push('}');
        }
        out.push_str("]}");
    }
    out.push_str("]}");
    out
}

fn groups<'r>(results: &'r [LintResult], rule: &str) -> Vec<Group<'r>> {
    let mut groups: Vec<Group<'r>> = Vec::new();
    for result in results.iter().filter(|r| rule.is_empty() || r.code == rule) {
        match groups.iter_mut().find(|g| (g.code, g.severity) == (result.code, result.severity)) {
            Some(group) => group.results.push(result),
            None => groups.push(Group { code: result.code, severity: result.severity, results: vec![result] }),
        }
    }
    groups.sort_by(|a, b| (a.severity, b.results.len(), a.code).cmp(&(b.severity, a.results.len(), b.code)));
    groups
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::Document;
    use crate::lint::lint;

    const SOURCE: &str = "openapi: 3.0.3\ninfo: {title: t, version: '1'}\npaths:\n  /a:\n    get: {responses: {200: {description: d}}}\n    put: {responses: {'200': {description: d}}}\n";

    fn report(rule: &str, offset: usize, limit: usize) -> String {
        let doc = Document::parse(SOURCE.to_string()).expect("a document");
        to_json(&lint(&doc), &Page { rule, offset, limit })
    }

    #[test]
    fn rules_come_by_severity_and_then_by_count() {
        let report = report("", 0, 0);
        assert!(report.starts_with(r#"{"counts":{"error":1,"warn":9,"info":0,"hint":0},"#), "{report}");
        let at = |code: &str| report.find(code).unwrap_or_else(|| panic!("{code} in {report}"));
        assert!(at("parser") < at("operation-operationId") && at("operation-operationId") < at("info-contact"));
        assert!(report.contains(r#"{"code":"operation-operationId","severity":1,"count":2,"problems":[]}"#), "{report}");
    }

    #[test]
    fn a_page_of_one_rule() {
        let first = report("operation-operationId", 0, 1);
        let second = report("operation-operationId", 1, 5);
        assert!(first.contains(r#""path":["paths","/a","get"]"#) && !first.contains("put"), "{first}");
        assert!(second.contains(r#""path":["paths","/a","put"]"#) && !second.contains("get"), "{second}");
        assert!(second.contains(r#""count":2"#) && !second.contains("info-contact"));
        assert!(second.starts_with(r#"{"counts":{"error":1,"#), "the counts are of the whole document");
        assert!(report("operation-operationId", 2, 5).ends_with(r#""problems":[]}]}"#));
        assert!(report("no-such-rule", 0, 5).ends_with(r#""rules":[]}"#));
    }

    #[test]
    fn a_problem_has_its_message_path_and_range() {
        let report = report("operation-operationId", 0, 1);
        assert!(report.contains(r#"{"path":["paths","/a","get"],"message":"Operation must have \"operationId\".","severity":1,"range":{"start":{"line":4,"character":8},"#), "{report}");
    }
}
