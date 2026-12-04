use time::{format_description::well_known::Rfc3339, OffsetDateTime, UtcOffset};

pub fn now_utc() -> OffsetDateTime {
    OffsetDateTime::now_utc()
}

pub fn now_unix_secs() -> u64 {
    now_utc().unix_timestamp().max(0) as u64
}

pub fn now_unix_millis() -> u64 {
    (now_utc().unix_timestamp_nanos() / 1_000_000).max(0) as u64
}

pub fn format_rfc3339(dt: OffsetDateTime) -> String {
    let utc = dt.to_offset(UtcOffset::UTC);
    utc.format(&Rfc3339)
        .unwrap_or_else(|_| format_rfc3339_millis(utc))
}

pub fn now_rfc3339() -> String {
    format_rfc3339(now_utc())
}

pub fn format_rfc3339_millis(dt: OffsetDateTime) -> String {
    let utc = dt.to_offset(UtcOffset::UTC);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        utc.year(),
        u8::from(utc.month()),
        utc.day(),
        utc.hour(),
        utc.minute(),
        utc.second(),
        utc.millisecond(),
    )
}

pub fn now_rfc3339_millis() -> String {
    format_rfc3339_millis(now_utc())
}

pub fn now_compact_date() -> String {
    let dt = now_utc();
    format!("{:04}{:02}{:02}", dt.year(), u8::from(dt.month()), dt.day())
}

pub fn now_compact_timestamp() -> String {
    let dt = now_utc();
    format!(
        "{:04}{:02}{:02}_{:02}{:02}{:02}",
        dt.year(),
        u8::from(dt.month()),
        dt.day(),
        dt.hour(),
        dt.minute(),
        dt.second(),
    )
}

pub fn now_compact_timestamp_millis_utc() -> String {
    let dt = now_utc();
    format!(
        "{:04}{:02}{:02}T{:02}{:02}{:02}{:03}Z",
        dt.year(),
        u8::from(dt.month()),
        dt.day(),
        dt.hour(),
        dt.minute(),
        dt.second(),
        dt.millisecond(),
    )
}

pub fn parse_rfc3339_utc(value: &str) -> Option<OffsetDateTime> {
    if !matches!(value.as_bytes().get(10), Some(b'T' | b't' | b' ')) {
        return None;
    }
    OffsetDateTime::parse(value, &Rfc3339)
        .ok()
        .and_then(|dt| dt.checked_to_offset(UtcOffset::UTC))
}

pub fn from_unix_secs(timestamp: i64) -> Option<OffsetDateTime> {
    OffsetDateTime::from_unix_timestamp(timestamp).ok()
}

pub fn from_unix_millis(timestamp: i64) -> Option<OffsetDateTime> {
    OffsetDateTime::from_unix_timestamp_nanos(i128::from(timestamp) * 1_000_000).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc3339_millis_matches_iso_utc_format() {
        let dt = from_unix_secs(1_700_000_000).expect("valid timestamp");
        assert_eq!(format_rfc3339_millis(dt), "2023-11-14T22:13:20.000Z");
        assert_eq!(parse_rfc3339_utc("2023-11-14T22:13:20.000Z"), Some(dt));
        assert_eq!(parse_rfc3339_utc("2023-11-14 22:13:20Z"), Some(dt));
        assert_eq!(parse_rfc3339_utc("2023-11-14X22:13:20Z"), None);
        assert_eq!(parse_rfc3339_utc("9999-12-31T23:59:59-01:00"), None);
        assert_eq!(parse_rfc3339_utc("not-a-timestamp"), None);
    }
}
