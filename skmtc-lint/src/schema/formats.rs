//! The `ajv-formats` 2.1.1 "full" formats Spectral registers. Its patterns are
//! copied verbatim and run with JavaScript semantics.
//!
//! In part translated from `ajv-formats`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::js::Cache;

/// Which JSON type a format checks. Other types pass untouched.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum FormatType {
    String,
    Number,
}

pub fn format_type(name: &str) -> Option<FormatType> {
    match name {
        "int32" | "int64" | "float" | "double" => Some(FormatType::Number),
        "date" | "time" | "date-time" | "duration" | "uri" | "uri-reference" | "uri-template" | "url" | "email" | "hostname" | "ipv4"
        | "ipv6" | "regex" | "uuid" | "json-pointer" | "json-pointer-uri-fragment" | "relative-json-pointer" | "byte" | "password"
        | "binary" => Some(FormatType::String),
        _ => None,
    }
}

const DURATION: &str = r"^P(?!$)((\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?|(\d+W)?)$";
const URI_REFERENCE: &str = r#"^(?:[a-z][a-z0-9+\-.]*:)?(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$"#;
const URI_TEMPLATE: &str = r#"^(?:(?:[^\x00-\x20"'<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?)*\})*$"#;
const URL: &str = r"^(?:https?|ftp):\/\/(?:\S+(?::\S*)?@)?(?:(?!(?:10|127)(?:\.\d{1,3}){3})(?!(?:169\.254|192\.168)(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z0-9\u{00a1}-\u{ffff}]+-)*[a-z0-9\u{00a1}-\u{ffff}]+)(?:\.(?:[a-z0-9\u{00a1}-\u{ffff}]+-)*[a-z0-9\u{00a1}-\u{ffff}]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$";
const EMAIL: &str = r"^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$";
const HOSTNAME: &str = r"^(?=.{1,253}\.?$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*\.?$";
const IPV4: &str = r"^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$";
const IPV6: &str = r"^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$";
const UUID: &str = r"^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$";
const JSON_POINTER: &str = r"^(?:\/(?:[^~/]|~0|~1)*)*$";
const JSON_POINTER_URI_FRAGMENT: &str = r"^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$";
const RELATIVE_JSON_POINTER: &str = r"^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$";
const URI: &str = r"^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$";
const BYTE: &str = r"^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$";
const DATE: &str = r"^(\d\d\d\d)-(\d\d)-(\d\d)$";
const TIME: &str = r"^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|[+-]\d\d(?::?\d\d)?)?$";

fn date(cache: &Cache, s: &str) -> bool {
    let Some(regex) = cache.get(DATE, "") else { return false };
    let Some(m) = regex.find(s) else { return false };
    let group = |i: usize| m.group(i).and_then(|r| s[r].parse::<u32>().ok()).unwrap_or(0);
    let (year, month, day) = (group(1), group(2), group(3));
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    const DAYS: [u32; 13] = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    (1..=12).contains(&month) && day >= 1 && day <= if month == 2 && leap { 29 } else { DAYS[month as usize] }
}

fn time(cache: &Cache, s: &str, with_time_zone: bool) -> bool {
    let Some(regex) = cache.get(TIME, "i") else { return false };
    let Some(m) = regex.find(s) else { return false };
    let group = |i: usize| m.group(i).and_then(|r| s[r].parse::<u32>().ok()).unwrap_or(0);
    let (hour, minute, second) = (group(1), group(2), group(3));
    // An unmatched group is `undefined`, which is `!== ""`.
    let time_zone_empty = m.group(5).is_some_and(|r| r.is_empty());
    ((hour <= 23 && minute <= 59 && second <= 59) || (hour == 23 && minute == 59 && second == 60)) && (!with_time_zone || !time_zone_empty)
}

/// `str.split(/t|\s/i)` for the date-time check: JavaScript `\s`.
fn split_date_time(s: &str) -> Vec<&str> {
    let is_separator = |c: char| {
        c == 't' || c == 'T' || matches!(c, '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
    };
    s.split(is_separator).collect()
}

/// Validates a string against a string format.
pub fn check_string(cache: &Cache, name: &str, s: &str) -> bool {
    match name {
        "date" => date(cache, s),
        "time" => time(cache, s, false),
        "date-time" => {
            let parts = split_date_time(s);
            parts.len() == 2 && date(cache, parts[0]) && time(cache, parts[1], true)
        }
        "duration" => cache.test(DURATION, "", s),
        "uri" => (s.contains('/') || s.contains(':')) && cache.test(URI, "i", s),
        "uri-reference" => cache.test(URI_REFERENCE, "i", s),
        "uri-template" => cache.test(URI_TEMPLATE, "i", s),
        "url" => cache.test(URL, "iu", s),
        "email" => cache.test(EMAIL, "i", s),
        "hostname" => cache.test(HOSTNAME, "i", s),
        "ipv4" => cache.test(IPV4, "", s),
        "ipv6" => cache.test(IPV6, "i", s),
        "regex" => !cache.test(r"[^\\]\\Z", "", s) && cache.get(s, "").is_some(),
        "uuid" => cache.test(UUID, "i", s),
        "json-pointer" => cache.test(JSON_POINTER, "", s),
        "json-pointer-uri-fragment" => cache.test(JSON_POINTER_URI_FRAGMENT, "i", s),
        "relative-json-pointer" => cache.test(RELATIVE_JSON_POINTER, "", s),
        // `BYTE` has the `m` flag, so `^` and `$` match at line breaks.
        "byte" => cache.test(BYTE, "m", s),
        _ => true,
    }
}

/// Validates a number against a number format.
pub fn check_number(name: &str, v: f64) -> bool {
    let is_integer = v.is_finite() && v.trunc() == v;
    match name {
        "int32" => is_integer && (-2147483648.0..=2147483647.0).contains(&v),
        "int64" => is_integer,
        _ => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_match_ajv_formats() {
        let r = Cache::default();
        assert!(check_string(&r, "date-time", "2024-02-29T12:00:00Z"));
        assert!(!check_string(&r, "date-time", "2023-02-29T12:00:00Z"));
        // ajv-formats 2.1.1 compares a missing time zone (`undefined`) with
        // `""`, so a date-time without one passes.
        assert!(check_string(&r, "date-time", "2024-01-01T12:00:00"));
        assert!(check_string(&r, "time", "12:00:00"));
        assert!(check_string(&r, "uuid", "023e105f-4ecd-4b6a-9e8e-2bce2e3f2fa4"));
        assert!(!check_string(&r, "uuid", "abc"));
        assert!(check_string(&r, "email", "a@b.co"));
        assert!(check_string(&r, "uri", "https://example.com/x"));
        assert!(!check_string(&r, "uri", "example"));
        assert!(check_string(&r, "ipv4", "10.0.0.1"));
        assert!(check_string(&r, "byte", "aGk="));
        assert!(!check_string(&r, "regex", "("));
        assert!(check_number("int32", 5.0) && !check_number("int32", 5.5) && !check_number("int32", 3e9));
    }
}
