use reqwest::StatusCode;

pub(super) fn steam_api_url(base_url: &str, path: &str) -> String {
    format!(
        "{}/{}",
        base_url.trim_end_matches('/'),
        path.trim_start_matches('/')
    )
}

pub(super) fn request_error(context: &str, error: reqwest::Error) -> String {
    format!("{context}: {}", error.without_url())
}

pub(super) fn check_steam_web_api_status(status: StatusCode, context: &str) -> Result<(), String> {
    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return Err(format!(
            "{context} was rejected by the Steam Web API (HTTP {status}). Your Steam Web API key may be invalid or revoked — update it in Settings."
        ));
    }
    if status == StatusCode::TOO_MANY_REQUESTS {
        return Err(format!(
            "{context} was rate-limited by the Steam Web API (HTTP {status}). Wait a moment and try again."
        ));
    }
    if !status.is_success() {
        return Err(format!(
            "{context} failed with HTTP {status} from the Steam Web API. Steam may be temporarily unavailable; try again shortly."
        ));
    }
    Ok(())
}

pub(super) fn check_steam_web_api_body(body: &str, context: &str) -> Result<(), String> {
    if body.trim_start().starts_with('<') {
        return Err(format!(
            "{context} received HTML instead of JSON from the Steam Web API. Check your Steam Web API key, network connection, or proxy settings."
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn request_errors_do_not_expose_secret_query_parameters() {
        let secret = "sentinel-steam-api-secret";
        let error = reqwest::Client::new()
            .get(format!("http://127.0.0.1:0/test?key={secret}"))
            .send()
            .await
            .expect_err("the reserved local port must refuse the connection");

        let message = request_error("Steam request failed", error);
        assert!(!message.contains(secret));
        assert!(!message.contains("key="));
    }
}
