use serde::Deserialize;

use crate::http_policy::{client_for_scope, HttpProxyScope};

use super::profile::fetch_player_summary_from_base;
use super::types::{ApiKeyTestResult, OwnedGame, SteamAppListItem};
use super::utils::{
    check_steam_web_api_body, check_steam_web_api_status, request_error, steam_api_url,
};

const STEAM_API_BASE_URL: &str = "https://api.steampowered.com";

#[derive(Debug, Deserialize)]
struct OwnedGamesResponse {
    response: OwnedGamesInner,
}

#[derive(Debug, Deserialize)]
struct OwnedGamesInner {
    #[allow(dead_code)]
    game_count: Option<u64>,
    games: Option<Vec<OwnedGame>>,
}

#[derive(Debug, Deserialize)]
pub(super) struct SteamAppListResponse {
    pub(super) response: SteamAppListInner,
}

#[derive(Debug, Deserialize)]
pub(super) struct SteamAppListInner {
    #[serde(default)]
    pub(super) apps: Vec<SteamAppListItem>,
    #[serde(default)]
    pub(super) have_more_results: bool,
    #[serde(default)]
    pub(super) last_appid: u64,
}

pub async fn fetch_library(api_key: String, steam_id64: String) -> Result<Vec<OwnedGame>, String> {
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;
    fetch_library_from_base(&client, STEAM_API_BASE_URL, &api_key, &steam_id64).await
}

pub async fn test_steam_api_key(
    api_key: String,
    steam_id64: String,
) -> Result<ApiKeyTestResult, String> {
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;
    test_steam_api_key_from_base(&client, STEAM_API_BASE_URL, &api_key, &steam_id64).await
}

pub(super) async fn test_steam_api_key_from_base(
    client: &reqwest::Client,
    base_url: &str,
    api_key: &str,
    steam_id64: &str,
) -> Result<ApiKeyTestResult, String> {
    let raw_games = fetch_raw_library_from_base(client, base_url, api_key, steam_id64).await?;
    let library_likely_private = raw_games.is_empty();
    let game_count = raw_games
        .into_iter()
        .filter(|game| !is_transient_library_app(game))
        .count();
    let persona_name = fetch_player_summary_from_base(client, base_url, api_key, steam_id64)
        .await
        .ok()
        .map(|summary| summary.personaname)
        .filter(|name| !name.trim().is_empty());

    Ok(ApiKeyTestResult {
        persona_name,
        game_count,
        library_likely_private,
    })
}

pub(super) async fn fetch_library_from_base(
    client: &reqwest::Client,
    base_url: &str,
    api_key: &str,
    steam_id64: &str,
) -> Result<Vec<OwnedGame>, String> {
    let raw_games = fetch_raw_library_from_base(client, base_url, api_key, steam_id64).await?;
    Ok(raw_games
        .into_iter()
        .filter(|game| !is_transient_library_app(game))
        .collect())
}

async fn fetch_raw_library_from_base(
    client: &reqwest::Client,
    base_url: &str,
    api_key: &str,
    steam_id64: &str,
) -> Result<Vec<OwnedGame>, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err(
            "Steam Web API key is missing. Update your Steam Web API key in Settings.".to_string(),
        );
    }

    let steam_id = steam_id64.trim();
    if steam_id.is_empty() {
        return Err(
            "Steam ID64 is missing. Check your Steam account settings or re-run setup.".to_string(),
        );
    }

    let url = steam_api_url(base_url, "IPlayerService/GetOwnedGames/v1/");
    let response = client
        .get(url)
        .query(&[
            ("key", key),
            ("steamid", steam_id),
            ("include_appinfo", "1"),
            ("include_played_free_games", "1"),
            ("format", "json"),
        ])
        .send()
        .await
        .map_err(|error| request_error("HTTP request failed", error))?;

    let status = response.status();
    check_steam_web_api_status(status, "Steam library request")?;

    let text = response
        .text()
        .await
        .map_err(|error| request_error("Failed to read Steam library response", error))?;

    check_steam_web_api_body(&text, "Steam library request")?;

    let data: OwnedGamesResponse = serde_json::from_str(&text)
        .map_err(|error| format!("Failed to parse Steam library response: {error}"))?;

    Ok(data.response.games.unwrap_or_default())
}

pub async fn fetch_steam_app_list(api_key: String) -> Result<Vec<SteamAppListItem>, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("Steam Web API key is required to refresh the Steam app index.".to_string());
    }

    let client = client_for_scope(HttpProxyScope::SteamApi, Some("Repressurizer/0.1"))?;

    let mut apps = Vec::new();
    let mut last_appid = 0u64;

    loop {
        let response = client
            .get("https://api.steampowered.com/IStoreService/GetAppList/v1/")
            .query(&[
                ("key", key),
                ("include_games", "true"),
                ("include_dlc", "true"),
                ("include_software", "true"),
                ("include_videos", "false"),
                ("include_hardware", "false"),
                ("max_results", "50000"),
            ])
            .query(&[("last_appid", last_appid.to_string())])
            .send()
            .await
            .map_err(|error| request_error("Steam app list request failed", error))?;

        let status = response.status();
        check_steam_web_api_status(status, "Steam app list request")?;

        let text = response
            .text()
            .await
            .map_err(|error| request_error("Failed to read Steam app list response", error))?;

        check_steam_web_api_body(&text, "Steam app list request")?;

        let page: SteamAppListResponse = serde_json::from_str(&text)
            .map_err(|e| format!("Failed to parse Steam app list: {}", e))?;
        apps.extend(page.response.apps);

        if !page.response.have_more_results || page.response.last_appid == 0 {
            break;
        }
        if page.response.last_appid <= last_appid {
            break;
        }
        last_appid = page.response.last_appid;
    }

    apps.retain(|app| !app.name.trim().is_empty());
    apps.sort_by_key(|app| app.appid);
    apps.dedup_by_key(|app| app.appid);
    Ok(apps)
}

pub(super) fn is_transient_library_app(game: &OwnedGame) -> bool {
    let name = game.name.to_ascii_lowercase();
    let normalized = name.replace([':', '-', '_', '(', ')', '[', ']'], " ");
    let words = normalized.split_whitespace().collect::<Vec<_>>();
    let has_phrase = |phrase: &[&str]| words.windows(phrase.len()).any(|window| window == phrase);

    has_phrase(&["open", "beta"])
        || has_phrase(&["closed", "beta"])
        || has_phrase(&["public", "beta"])
        || has_phrase(&["technical", "test"])
        || has_phrase(&["server", "test"])
        || has_phrase(&["network", "test"])
        || has_phrase(&["beta", "test"])
        || words.contains(&"playtest")
        || words.last() == Some(&"demo")
}
