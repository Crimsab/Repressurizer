use reqwest::StatusCode;
use serde::Deserialize;
use std::collections::HashMap;

use crate::http_policy::{client_for_scope, HttpProxyScope};

use super::types::{AchievementInfo, AchievementSummary};
use super::utils::{check_steam_web_api_status, request_error};

fn check_achievements_status(status: StatusCode, context: &str) -> Result<(), String> {
    if matches!(
        status,
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS
    ) || status.is_server_error()
    {
        check_steam_web_api_status(status, context)?;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
struct PlayerAchievementsResponse {
    playerstats: Option<PlayerAchievementsInner>,
}

#[derive(Debug, Deserialize)]
struct PlayerAchievementsInner {
    success: Option<bool>,
    error: Option<String>,
    achievements: Option<Vec<PlayerAchievement>>,
}

#[derive(Debug, Deserialize)]
struct PlayerAchievement {
    apiname: String,
    achieved: u32,
    #[serde(default)]
    unlocktime: u64,
}

#[derive(Debug, Deserialize)]
struct SchemaResponse {
    game: Option<SchemaGame>,
}

#[derive(Debug, Deserialize)]
struct SchemaGame {
    #[serde(rename = "availableGameStats")]
    available_game_stats: Option<SchemaStats>,
}

#[derive(Debug, Deserialize)]
struct SchemaStats {
    achievements: Option<Vec<SchemaAchievement>>,
}

#[derive(Debug, Deserialize)]
struct SchemaAchievement {
    name: String,
    #[serde(rename = "displayName")]
    display_name: Option<String>,
    description: Option<String>,
    icon: Option<String>,
    icongray: Option<String>,
}

async fn read_player_response(
    status: StatusCode,
    body: impl std::future::Future<Output = reqwest::Result<String>>,
) -> Result<Vec<PlayerAchievement>, String> {
    let context = "Steam achievements request";
    // A throttled or failed service needs no body. A readable 403, however,
    // can distinguish a private profile from a rejected API key.
    if status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error() {
        check_steam_web_api_status(status, context)?;
    }
    match body.await {
        Ok(text) => player_achievements(status, &text),
        Err(error) => {
            check_steam_web_api_status(status, context)?;
            Err(request_error("Failed to read achievements response", error))
        }
    }
}

fn player_achievements(status: StatusCode, body: &str) -> Result<Vec<PlayerAchievement>, String> {
    let context = "Steam achievements request";
    // A profile privacy response may arrive as a 403 with a JSON body. Avoid
    // treating every 403 as a broken key, or caching a partial response as zero.
    let stats = serde_json::from_str::<PlayerAchievementsResponse>(body)
        .ok()
        .and_then(|response| response.playerstats);
    if let Some(message) = stats.as_ref().and_then(|stats| stats.error.as_ref()) {
        let reason = message.to_ascii_lowercase();
        if reason.contains("not public") || reason.contains("private") {
            return Err("Steam profile is private".into());
        }
        if (status.is_success() || status == StatusCode::BAD_REQUEST)
            && (reason.contains("no stats") || reason.contains("no achievements"))
        {
            return Ok(Vec::new());
        }
    }
    if status == StatusCode::NOT_FOUND {
        return Err("No achievements for this game".into());
    }
    check_steam_web_api_status(status, context)?;
    let invalid = || "Steam returned an incomplete achievements response".to_string();
    let stats = stats.ok_or_else(invalid)?;
    if stats.success == Some(false) || stats.error.is_some() {
        return Err(invalid());
    }
    match stats.achievements {
        Some(achievements) => Ok(achievements),
        None if stats.success == Some(true) => Ok(Vec::new()),
        None => Err(invalid()),
    }
}

pub async fn fetch_achievements(
    api_key: String,
    steam_id64: String,
    app_id: u64,
) -> Result<AchievementSummary, String> {
    let key = api_key.trim();
    let steam_id = steam_id64.trim();
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;

    // Fetch player achievements
    let player_resp = client
        .get("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/")
        .query(&[("key", key), ("steamid", steam_id)])
        .query(&[("appid", app_id)])
        .send()
        .await
        .map_err(|error| request_error("Failed to fetch achievements", error))?;

    let player_achievements =
        read_player_response(player_resp.status(), player_resp.text()).await?;

    if player_achievements.is_empty() {
        return Ok(AchievementSummary {
            total: 0,
            achieved: 0,
            achievements: Vec::new(),
        });
    }

    // Fetch schema for names/descriptions/icons
    let schema_resp = client
        .get("https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/")
        .query(&[("key", key)])
        .query(&[("appid", app_id)])
        .send()
        .await
        .map_err(|error| request_error("Failed to fetch schema", error))?;

    check_achievements_status(schema_resp.status(), "Steam achievement schema request")?;

    let schema_text = schema_resp
        .text()
        .await
        .map_err(|error| request_error("Failed to read schema response", error))?;

    let schema_data: SchemaResponse =
        serde_json::from_str(&schema_text).unwrap_or(SchemaResponse { game: None });

    let schema_map: HashMap<String, &SchemaAchievement> = schema_data
        .game
        .as_ref()
        .and_then(|g| g.available_game_stats.as_ref())
        .and_then(|s| s.achievements.as_ref())
        .map(|achs| achs.iter().map(|a| (a.name.clone(), a)).collect())
        .unwrap_or_default();

    let total = player_achievements.len() as u32;
    let achieved = player_achievements
        .iter()
        .filter(|a| a.achieved == 1)
        .count() as u32;

    let mut achievements: Vec<AchievementInfo> = player_achievements
        .iter()
        .map(|pa| {
            let schema = schema_map.get(&pa.apiname);
            AchievementInfo {
                api_name: pa.apiname.clone(),
                name: schema
                    .and_then(|s| s.display_name.clone())
                    .unwrap_or_else(|| pa.apiname.clone()),
                description: schema
                    .and_then(|s| s.description.clone())
                    .unwrap_or_default(),
                achieved: pa.achieved == 1,
                unlock_time: pa.unlocktime,
                icon: schema.and_then(|s| s.icon.clone()),
                icon_gray: schema.and_then(|s| s.icongray.clone()),
            }
        })
        .collect();

    // Sort: achieved first (by unlock time desc), then unachieved alphabetically
    achievements.sort_by(|a, b| match (a.achieved, b.achieved) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        (true, true) => b.unlock_time.cmp(&a.unlock_time),
        (false, false) => a.name.cmp(&b.name),
    });

    Ok(AchievementSummary {
        total,
        achieved,
        achievements,
    })
}

/// Light version: only fetches counts (total/achieved), no schema lookup.
/// Used for bulk fetching in AchievementsPage — ~2x faster than full fetch.
pub async fn fetch_achievements_summary(
    api_key: String,
    steam_id64: String,
    app_id: u64,
) -> Result<(u32, u32), String> {
    let key = api_key.trim();
    let steam_id = steam_id64.trim();
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;

    let resp = client
        .get("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/")
        .query(&[("key", key), ("steamid", steam_id)])
        .query(&[("appid", app_id)])
        .send()
        .await
        .map_err(|error| request_error("Failed to fetch achievements", error))?;

    let achievements = read_player_response(resp.status(), resp.text()).await?;
    let total = achievements.len() as u32;
    let achieved = achievements.iter().filter(|a| a.achieved == 1).count() as u32;

    Ok((total, achieved))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn denial_status_survives_an_unreadable_body() {
        for status in [StatusCode::TOO_MANY_REQUESTS, StatusCode::BAD_GATEWAY] {
            let result =
                read_player_response(status, async { panic!("must not read this body") }).await;
            assert!(result.err().unwrap().contains(status.as_str()));
        }
        let client = reqwest::Client::new();
        for status in [
            StatusCode::UNAUTHORIZED,
            StatusCode::FORBIDDEN,
            StatusCode::OK,
        ] {
            // Generate a reqwest error locally, without contacting Steam.
            let error = client.get("invalid-url").build().unwrap_err();
            let message = read_player_response(status, std::future::ready(Err(error)))
                .await
                .err()
                .unwrap();
            if status.is_success() {
                assert!(message.contains("Failed to read"));
            } else {
                assert!(message.contains(status.as_str()));
                assert!(message.contains("Steam Web API"));
            }
        }
        let private = r#"{"playerstats":{"success":false,"error":"Profile is not public"}}"#;
        let result = read_player_response(
            StatusCode::FORBIDDEN,
            std::future::ready(Ok(private.into())),
        )
        .await;
        assert!(result.err().unwrap().contains("private"));
    }

    #[test]
    fn distinguishes_no_stats_from_private_or_invalid_responses() {
        for status in [StatusCode::OK, StatusCode::BAD_REQUEST] {
            let body = r#"{"playerstats":{"success":false,"error":"Requested app has no stats"}}"#;
            assert!(player_achievements(status, body).unwrap().is_empty());
        }
        for status in [StatusCode::OK, StatusCode::FORBIDDEN] {
            let body = r#"{"playerstats":{"success":false,"error":"Profile is not public"}}"#;
            assert!(player_achievements(status, body)
                .err()
                .unwrap()
                .contains("private"));
        }
        for body in [
            "<html>bad gateway</html>",
            "{}",
            r#"{"playerstats":{"success":false,"error":"sensitive server message"}}"#,
        ] {
            let err = player_achievements(StatusCode::OK, body).err().unwrap();
            assert!(err.contains("incomplete"));
            assert!(!err.contains("sensitive"));
        }
    }

    #[test]
    fn keeps_status_errors_and_valid_counts() {
        for status in [
            StatusCode::FORBIDDEN,
            StatusCode::TOO_MANY_REQUESTS,
            StatusCode::BAD_GATEWAY,
        ] {
            assert!(player_achievements(status, "{}")
                .err()
                .unwrap()
                .contains(status.as_str()));
        }
        let body =
            r#"{"playerstats":{"success":true,"achievements":[{"apiname":"first","achieved":1}]}}"#;
        assert_eq!(player_achievements(StatusCode::OK, body).unwrap().len(), 1);
    }
}
