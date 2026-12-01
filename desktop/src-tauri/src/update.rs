//! Updating the app through Tauri's updater, for the update banner
//! (frontend/src/api/desktop.ts). The banner expects what the server's
//! /api/update gives the single executable.

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

use crate::config;
use crate::sidecar::Sidecar;

/// The shape of the backend's updateInfo (backend/internal/server/update.go).
#[derive(Serialize)]
pub struct UpdateInfo {
    current: String,
    latest: String,
    available: bool,
    page: String,
}

#[derive(Serialize)]
pub struct Installed {
    version: String,
}

/// Whether a newer release exists. A debug build, or one made without the
/// updater's public key, never offers one.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateInfo, String> {
    let mut info = UpdateInfo {
        current: app.package_info().version.to_string(),
        latest: String::new(),
        available: false,
        page: String::new(),
    };
    if !updates_enabled(&app) {
        return Ok(info);
    }
    let found = app.updater().map_err(text)?.check().await.map_err(text)?;
    if let Some(update) = found {
        info.latest = tag(&update.version);
        info.page = format!("{}{}", config::RELEASE_PAGE, update.version);
        info.available = true;
    }
    Ok(info)
}

/// Downloads the latest release, checks its signature and installs it. On
/// Windows the installer takes over and the app quits; the server is stopped
/// first so its file can be replaced.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<Installed, String> {
    if !updates_enabled(&app) {
        return Err("This build of Klean doesn't update itself.".into());
    }
    let handle = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || stop_server(&handle))
        .build()
        .map_err(text)?;
    let Some(update) = updater.check().await.map_err(text)? else {
        return Err("Klean is already up to date.".into());
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(text)?;
    Ok(Installed {
        version: tag(&update.version),
    })
}

/// Starts the app again, on the version just installed. The server stops on
/// the way out (see main.rs).
#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.request_restart();
}

pub fn stop_server(app: &AppHandle) {
    if let Some(sidecar) = app.try_state::<Sidecar>() {
        sidecar.stop();
    }
}

fn updates_enabled(app: &AppHandle) -> bool {
    let pubkey = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .unwrap_or_default();
    !cfg!(debug_assertions) && !pubkey.is_empty()
}

/// A version as the release tags it, like the single executable shows it.
fn tag(version: &str) -> String {
    format!("v{version}")
}

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}
