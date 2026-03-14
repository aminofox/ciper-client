use keyring::Entry;
use serde::Serialize;
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
    thread,
};
use url::Url;

const KEYRING_SERVICE: &str = "ciper-client";

// ── OS Keychain ──────────────────────────────────────────────────────────────

#[tauri::command]
fn keychain_get(account: String) -> Result<Option<String>, String> {
    let entry = Entry::new(KEYRING_SERVICE, &account).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(pass) => Ok(Some(pass)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn keychain_set(account: String, secret: String) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, &account).map_err(|e| e.to_string())?;
    entry.set_password(&secret).map_err(|e| e.to_string())
}

#[tauri::command]
fn keychain_delete(account: String) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, &account).map_err(|e| e.to_string())?;
    match entry.delete_password() {
        Ok(_) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Clone, Default)]
struct OAuthState {
    callback: Arc<Mutex<Option<OAuthCallbackPayload>>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OAuthCallbackPayload {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OAuthServerInfo {
    redirect_uri: String,
}

#[tauri::command]
fn start_oauth_callback_server(state: tauri::State<OAuthState>) -> Result<OAuthServerInfo, String> {
    if let Ok(mut callback) = state.callback.lock() {
        *callback = None;
    }

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|err| err.to_string())?;
    let port = listener.local_addr().map_err(|err| err.to_string())?.port();
    let callback_store = state.callback.clone();

    thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buffer = [0_u8; 4096];
            let bytes_read = stream.read(&mut buffer).unwrap_or_default();
            let request = String::from_utf8_lossy(&buffer[..bytes_read]);
            let path = request
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .unwrap_or("/");

            let payload = Url::parse(&format!("http://127.0.0.1{}", path))
                .ok()
                .map(|url| {
                    let mut code = None;
                    let mut state_value = None;
                    let mut error = None;
                    for (key, value) in url.query_pairs() {
                        match key.as_ref() {
                            "code" => code = Some(value.into_owned()),
                            "state" => state_value = Some(value.into_owned()),
                            "error" => error = Some(value.into_owned()),
                            _ => {}
                        }
                    }
                    OAuthCallbackPayload {
                        code,
                        state: state_value,
                        error,
                    }
                })
                .unwrap_or(OAuthCallbackPayload {
                    code: None,
                    state: None,
                    error: Some("invalid_callback".into()),
                });

            if let Ok(mut callback) = callback_store.lock() {
                *callback = Some(payload);
            }

            let body = r#"<html><body style='font-family: sans-serif; padding: 24px;'><h2>Authentication complete</h2><p>You can close this window and return to Ciper Client.</p></body></html>"#;
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(response.as_bytes());
        }
    });

    Ok(OAuthServerInfo {
        redirect_uri: format!("http://127.0.0.1:{}/callback", port),
    })
}

#[tauri::command]
fn poll_oauth_callback(
    state: tauri::State<OAuthState>,
) -> Result<Option<OAuthCallbackPayload>, String> {
    let mut callback = state.callback.lock().map_err(|err| err.to_string())?;
    Ok(callback.take())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(OAuthState::default())
        .invoke_handler(tauri::generate_handler![
            start_oauth_callback_server,
            poll_oauth_callback,
            keychain_get,
            keychain_set,
            keychain_delete,
        ])
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
