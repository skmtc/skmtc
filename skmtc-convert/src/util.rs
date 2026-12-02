//! Small helpers on `Value` that every step uses. A step keeps the helpers
//! that only it needs in its own file.

use skmtc_overlays::value::Value;

/// The members of an object, or `None` for any other value.
pub fn members(value: &Value) -> Option<&Vec<(Box<str>, Value)>> {
    match value {
        Value::Object(members) => Some(members),
        _ => None,
    }
}

pub fn members_mut(value: &mut Value) -> Option<&mut Vec<(Box<str>, Value)>> {
    match value {
        Value::Object(members) => Some(members),
        _ => None,
    }
}

/// The value of `key` in an object, to change.
pub fn get_mut<'a>(value: &'a mut Value, key: &str) -> Option<&'a mut Value> {
    members_mut(value)?.iter_mut().find(|(name, _)| &**name == key).map(|(_, value)| value)
}

/// Sets `key` of an object: in the place of the old value, or at the end.
/// Does nothing for a value that is not an object.
pub fn set(value: &mut Value, key: &str, new: Value) {
    if let Some(members) = members_mut(value) {
        match members.iter_mut().find(|(name, _)| &**name == key) {
            Some((_, old)) => *old = new,
            None => members.push((key.into(), new)),
        }
    }
}

/// Takes `key` out of an object and returns its value.
pub fn remove(value: &mut Value, key: &str) -> Option<Value> {
    let members = members_mut(value)?;
    let at = members.iter().position(|(name, _)| &**name == key)?;
    Some(members.remove(at).1)
}

/// Gives the member `from` the name `to`, in its place. Returns whether
/// there was such a member.
pub fn rename(value: &mut Value, from: &str, to: &str) -> bool {
    match members_mut(value).and_then(|members| members.iter_mut().find(|(name, _)| &**name == from)) {
        Some((name, _)) => {
            *name = to.into();
            true
        }
        None => false,
    }
}

/// The text of a string value.
pub fn as_str(value: &Value) -> Option<&str> {
    match value {
        Value::String(text) => Some(text),
        _ => None,
    }
}

/// The text of the string at `key` of an object.
pub fn str_at<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(as_str)
}

pub fn string(text: &str) -> Value {
    Value::String(text.into())
}

/// An object with these members.
pub fn object(members: Vec<(&str, Value)>) -> Value {
    Value::Object(members.into_iter().map(|(key, value)| (key.into(), value)).collect())
}

/// One part of a JSON pointer: `~` is `~0` and `/` is `~1`.
pub fn pointer_part(key: &str) -> String {
    key.replace('~', "~0").replace('/', "~1")
}

/// `pointer` with one more part.
pub fn child_pointer(pointer: &str, key: &str) -> String {
    format!("{pointer}/{}", pointer_part(key))
}

/// The HTTP methods that a Path Item of OpenAPI 3.0 and 3.1 has as keys.
pub const METHODS: [&str; 8] = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(json: &str) -> Value {
        Value::parse(json.to_string()).unwrap()
    }

    #[test]
    fn changes_the_members_of_an_object() {
        let mut value = parse(r#"{"a":1,"b":2}"#);
        set(&mut value, "a", string("x"));
        set(&mut value, "c", Value::Null);
        assert_eq!(remove(&mut value, "b"), Some(Value::Number("2".into())));
        assert!(rename(&mut value, "c", "d"));
        assert!(!rename(&mut value, "nope", "e"));
        assert_eq!(value.to_json(0), r#"{"a":"x","d":null}"#);
    }

    #[test]
    fn writes_pointer_parts() {
        assert_eq!(child_pointer("#/paths", "/pets/{id}"), "#/paths/~1pets~1{id}");
        assert_eq!(pointer_part("a~b"), "a~0b");
    }
}
