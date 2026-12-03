//! Klean's windows. They show the Go server's pages; a link anywhere else
//! (a release page, a source in a chat) opens in the default browser.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

use crate::config;

/// Numbers the windows opened from a page ("Open in new tab").
static OPENED: AtomicUsize = AtomicUsize::new(0);

/// Opens the main window on the loading page. origin is the server's, the
/// only place its windows may go.
pub fn create_main(app: &AppHandle, origin: String) -> tauri::Result<WebviewWindow> {
    let page = WebviewUrl::App(config::LOADING_PAGE.into());
    builder(app, config::MAIN_WINDOW, page, origin).build()
}

/// Shows the main window of the copy already running, for a second launch.
pub fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(config::MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Why Klean couldn't start, kept for the loading page if it hasn't loaded yet.
#[derive(Default)]
pub struct StartError(Mutex<Option<String>>);

/// Puts message on the loading page in place of "Starting…".
pub fn show_error(window: &WebviewWindow, message: &str) {
    *window.state::<StartError>().0.lock().unwrap() = Some(message.to_string());
    put_error(window);
}

fn put_error(window: &WebviewWindow) {
    if let Some(message) = window.state::<StartError>().0.lock().unwrap().as_deref() {
        let text = serde_json::to_string(message).unwrap_or_default();
        let _ = window.eval(format!("showError({text})"));
    }
}

/// A window with Klean's rules: it stays on origin (or the app's own loading
/// page), sends other links to the browser, and opens Klean's own links in
/// another window like itself.
fn builder<'a>(
    app: &'a AppHandle,
    label: &str,
    url: WebviewUrl,
    origin: String,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let (width, height) = config::WINDOW_SIZE;
    let (min_width, min_height) = config::WINDOW_MIN_SIZE;
    let nav_app = app.clone();
    let nav_origin = origin.clone();
    let new_app = app.clone();
    WebviewWindowBuilder::new(app, label, url)
        .title(config::WINDOW_TITLE)
        .inner_size(width, height)
        .min_inner_size(min_width, min_height)
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished && is_loading_page(page.url()) {
                put_error(&window);
            }
        })
        .on_navigation(move |url| {
            let ours = is_ours(url, &nav_origin);
            if !ours {
                open_in_browser(&nav_app, url);
            }
            ours
        })
        .on_new_window(move |url, features| {
            if !is_ours(&url, &origin) {
                open_in_browser(&new_app, &url);
                return NewWindowResponse::Deny;
            }
            let label = format!("window-{}", OPENED.fetch_add(1, Ordering::Relaxed));
            let opened = builder(&new_app, &label, WebviewUrl::External(url), origin.clone())
                .window_features(features)
                .build();
            match opened {
                Ok(window) => NewWindowResponse::Create { window },
                Err(_) => NewWindowResponse::Deny,
            }
        })
        // A report or file saved from Klean goes to the Downloads folder,
        // under the name the page gave it.
        .on_download(|_, event| !matches!(event, DownloadEvent::Finished { success: false, .. }))
}

/// Whether url is one of Klean's pages: the server's, or the loading page
/// the app serves itself (tauri://localhost, or http(s)://tauri.localhost on Windows).
fn is_ours(url: &Url, origin: &str) -> bool {
    url.origin().ascii_serialization() == origin || is_loading_page(url)
}

fn is_loading_page(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}
