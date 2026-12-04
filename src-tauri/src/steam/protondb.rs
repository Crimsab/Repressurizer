use crate::http_policy::{client_for_scope, HttpProxyScope};
use crate::time_util;
use serde::{Deserialize, Serialize};

const PROTONDB_BASE_URL: &str = "https://www.protondb.com";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProtonDbSummary {
    pub app_id: u64,
    pub tier: String,
    pub best_reported_tier: Option<String>,
    pub trending_tier: Option<String>,
    pub confidence: Option<String>,
    pub score: Option<f64>,
    pub total: u32,
    pub fetched_at: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawProtonDbSummary {
    tier: Option<String>,
    best_reported_tier: Option<String>,
    trending_tier: Option<String>,
    confidence: Option<String>,
    score: Option<f64>,
    total: Option<u32>,
}

fn normalize_tier(raw: Option<&str>) -> Option<String> {
    let normalized = raw?.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "native" | "platinum" | "gold" | "silver" | "bronze" | "borked" | "pending" => {
            Some(normalized)
        }
        _ => None,
    }
}

#[tauri::command]
pub async fn fetch_protondb_summary(app_id: u64) -> Result<ProtonDbSummary, String> {
    if app_id == 0 {
        return Err("Steam App ID must be positive".to_string());
    }
    let client = client_for_scope(HttpProxyScope::SteamStore, None)?;
    fetch_protondb_summary_from_base(&client, PROTONDB_BASE_URL, app_id).await
}

pub(crate) async fn fetch_protondb_summary_from_base(
    client: &reqwest::Client,
    base_url: &str,
    app_id: u64,
) -> Result<ProtonDbSummary, String> {
    let url = format!(
        "{}/api/v1/reports/summaries/{}.json",
        base_url.trim_end_matches('/'),
        app_id
    );
    let response = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|error| format!("ProtonDB request failed: {error}"))?;

    let status = response.status();
    let fetched_at = time_util::now_unix_millis();

    if status == reqwest::StatusCode::NOT_FOUND {
        return Ok(ProtonDbSummary {
            app_id,
            tier: "pending".to_string(),
            best_reported_tier: None,
            trending_tier: None,
            confidence: None,
            score: None,
            total: 0,
            fetched_at,
        });
    }

    if !status.is_success() {
        return Err(format!("ProtonDB returned HTTP {}", status.as_u16()));
    }

    let raw: RawProtonDbSummary = response
        .json()
        .await
        .map_err(|error| format!("Failed to parse ProtonDB summary: {error}"))?;

    let tier = normalize_tier(raw.tier.as_deref()).unwrap_or_else(|| "pending".to_string());
    let score = raw.score.filter(|v| v.is_finite());

    Ok(ProtonDbSummary {
        app_id,
        tier,
        best_reported_tier: normalize_tier(raw.best_reported_tier.as_deref()),
        trending_tier: normalize_tier(raw.trending_tier.as_deref()),
        confidence: raw
            .confidence
            .map(|c| c.trim().to_ascii_lowercase())
            .filter(|c| !c.is_empty()),
        score,
        total: raw.total.unwrap_or(0),
        fetched_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn fetches_and_normalizes_protondb_summary() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/v1/reports/summaries/1145360.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "tier": "Platinum",
                "bestReportedTier": "platinum",
                "trendingTier": "gold",
                "confidence": "Strong",
                "score": 0.91,
                "total": 420
            })))
            .mount(&server)
            .await;

        let client = reqwest::Client::new();
        let summary = fetch_protondb_summary_from_base(&client, &server.uri(), 1_145_360)
            .await
            .expect("summary should succeed");

        assert_eq!(summary.app_id, 1_145_360);
        assert_eq!(summary.tier, "platinum");
        assert_eq!(summary.best_reported_tier.as_deref(), Some("platinum"));
        assert_eq!(summary.trending_tier.as_deref(), Some("gold"));
        assert_eq!(summary.confidence.as_deref(), Some("strong"));
        assert_eq!(summary.score, Some(0.91));
        assert_eq!(summary.total, 420);
        assert!(summary.fetched_at > 0);
    }

    #[tokio::test]
    async fn maps_404_to_pending_summary_and_surfaces_server_errors() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/v1/reports/summaries/999999.json"))
            .respond_with(ResponseTemplate::new(404))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/api/v1/reports/summaries/500000.json"))
            .respond_with(ResponseTemplate::new(503))
            .mount(&server)
            .await;

        let client = reqwest::Client::new();
        let pending = fetch_protondb_summary_from_base(&client, &server.uri(), 999_999)
            .await
            .expect("404 should become pending");
        assert_eq!(pending.tier, "pending");
        assert_eq!(pending.total, 0);

        let error = fetch_protondb_summary_from_base(&client, &server.uri(), 500_000)
            .await
            .expect_err("503 should return error");
        assert!(error.contains("503"));
    }
}
