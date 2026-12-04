use serde::Deserialize;
use std::collections::HashMap;

use crate::http_policy::{client_for_scope, HttpProxyScope};

use super::types::{FriendSummary, PlayerSummary};
use super::utils::{
    check_steam_web_api_body, check_steam_web_api_status, request_error, steam_api_url,
};

pub async fn resolve_vanity_url(api_key: String, vanity_url: String) -> Result<String, String> {
    let key = api_key.trim();
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;
    let response = client
        .get("https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/")
        .query(&[("key", key), ("vanityurl", vanity_url.as_str())])
        .send()
        .await
        .map_err(|error| request_error("Failed to resolve vanity URL", error))?;
    let status = response.status();
    check_steam_web_api_status(status, "Steam vanity URL lookup")?;
    let text = response
        .text()
        .await
        .map_err(|error| request_error("Failed to read vanity URL response", error))?;
    check_steam_web_api_body(&text, "Steam vanity URL lookup")?;

    #[derive(Deserialize)]
    struct VanityOuter {
        response: VanityInner,
    }
    #[derive(Deserialize)]
    struct VanityInner {
        steamid: Option<String>,
        success: u32,
    }

    let resp: VanityOuter = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if resp.response.success == 1 {
        resp.response
            .steamid
            .ok_or_else(|| "No Steam ID returned".to_string())
    } else {
        Err("Profile not found or is private".to_string())
    }
}

pub async fn fetch_player_summary(
    api_key: String,
    steam_id64: String,
) -> Result<PlayerSummary, String> {
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;
    fetch_player_summary_from_base(
        &client,
        "https://api.steampowered.com",
        &api_key,
        &steam_id64,
    )
    .await
}

pub(super) async fn fetch_player_summary_from_base(
    client: &reqwest::Client,
    base_url: &str,
    api_key: &str,
    steam_id64: &str,
) -> Result<PlayerSummary, String> {
    let key = api_key.trim();
    let url = steam_api_url(base_url, "ISteamUser/GetPlayerSummaries/v2/");
    let response = client
        .get(url)
        .query(&[("key", key), ("steamids", steam_id64.trim())])
        .send()
        .await
        .map_err(|error| request_error("Failed to fetch player summary", error))?;
    let status = response.status();
    check_steam_web_api_status(status, "Steam player summary request")?;
    let text = response
        .text()
        .await
        .map_err(|error| request_error("Failed to read player summary", error))?;
    check_steam_web_api_body(&text, "Steam player summary request")?;

    #[derive(Deserialize)]
    struct Outer {
        response: Inner,
    }
    #[derive(Deserialize)]
    struct Inner {
        players: Vec<PlayerData>,
    }
    #[derive(Deserialize)]
    struct PlayerData {
        steamid: String,
        personaname: String,
        #[serde(default)]
        avatar: String,
        #[serde(default)]
        avatarmedium: String,
    }

    let resp: Outer = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let player = resp
        .response
        .players
        .into_iter()
        .next()
        .ok_or("Player not found")?;

    Ok(PlayerSummary {
        steamid: player.steamid,
        personaname: player.personaname,
        avatar: player.avatar,
        avatarmedium: player.avatarmedium,
    })
}

pub async fn fetch_friend_list(
    api_key: String,
    steam_id64: String,
) -> Result<Vec<FriendSummary>, String> {
    let key = api_key.trim();
    let client = client_for_scope(HttpProxyScope::SteamApi, None)?;
    let response = client
        .get("https://api.steampowered.com/ISteamUser/GetFriendList/v1/")
        .query(&[
            ("key", key),
            ("steamid", steam_id64.as_str()),
            ("relationship", "friend"),
        ])
        .send()
        .await
        .map_err(|error| request_error("Failed to fetch friend list", error))?;
    let status = response.status();
    check_steam_web_api_status(status, "Steam friend list request")?;
    let text = response
        .text()
        .await
        .map_err(|error| request_error("Failed to read friend list", error))?;
    check_steam_web_api_body(&text, "Steam friend list request")?;

    #[derive(Deserialize)]
    struct FriendsOuter {
        friendslist: Option<FriendsList>,
    }
    #[derive(Deserialize)]
    struct FriendsList {
        #[serde(default)]
        friends: Vec<FriendRaw>,
    }
    #[derive(Deserialize)]
    struct FriendRaw {
        steamid: String,
        #[serde(default)]
        friend_since: u64,
    }

    let parsed: FriendsOuter = serde_json::from_str(&text).map_err(|e| {
        format!(
            "Failed to parse friend list: {}. The profile may be private or the API key may be invalid.",
            e
        )
    })?;
    let raw_friends = parsed.friendslist.map(|f| f.friends).unwrap_or_default();

    if raw_friends.is_empty() {
        return Ok(Vec::new());
    }

    let friend_since: HashMap<String, u64> = raw_friends
        .iter()
        .map(|f| (f.steamid.clone(), f.friend_since))
        .collect();
    let ids: Vec<String> = raw_friends.into_iter().map(|f| f.steamid).collect();
    let mut friends = Vec::new();

    for chunk in ids.chunks(100) {
        let summaries = fetch_player_summaries_chunk(&client, key, chunk).await?;
        for summary in summaries {
            friends.push(FriendSummary {
                friend_since: friend_since
                    .get(&summary.steamid)
                    .copied()
                    .unwrap_or_default(),
                steamid: summary.steamid,
                personaname: summary.personaname,
                avatar: summary.avatar,
                avatarmedium: summary.avatarmedium,
            });
        }
    }

    friends.sort_by(|a, b| {
        a.personaname
            .to_lowercase()
            .cmp(&b.personaname.to_lowercase())
    });
    Ok(friends)
}

async fn fetch_player_summaries_chunk(
    client: &reqwest::Client,
    api_key: &str,
    steam_ids: &[String],
) -> Result<Vec<PlayerSummary>, String> {
    if steam_ids.is_empty() {
        return Ok(Vec::new());
    }

    let steam_ids = steam_ids.join(",");
    let response = client
        .get("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/")
        .query(&[("key", api_key), ("steamids", steam_ids.as_str())])
        .send()
        .await
        .map_err(|error| request_error("Failed to fetch player summaries", error))?;
    let status = response.status();
    check_steam_web_api_status(status, "Steam player summaries request")?;
    let text = response
        .text()
        .await
        .map_err(|error| request_error("Failed to read player summaries", error))?;
    check_steam_web_api_body(&text, "Steam player summaries request")?;

    #[derive(Deserialize)]
    struct Outer {
        response: Inner,
    }
    #[derive(Deserialize)]
    struct Inner {
        players: Vec<PlayerData>,
    }
    #[derive(Deserialize)]
    struct PlayerData {
        steamid: String,
        personaname: String,
        #[serde(default)]
        avatar: String,
        #[serde(default)]
        avatarmedium: String,
    }

    let resp: Outer = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    Ok(resp
        .response
        .players
        .into_iter()
        .map(|player| PlayerSummary {
            steamid: player.steamid,
            personaname: player.personaname,
            avatar: player.avatar,
            avatarmedium: player.avatarmedium,
        })
        .collect())
}
