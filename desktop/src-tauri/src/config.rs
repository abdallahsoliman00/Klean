//! The desktop app's constants in one place, like backend/internal/config.

use std::net::Ipv4Addr;
use std::time::Duration;

/// The Go server, shipped beside the app's own executable (bundle.externalBin).
/// Not "klean": macOS and Windows would take it for the app's "Klean".
pub const SERVER_NAME: &str = "klean-server";
/// The server only listens on this machine.
pub const HOST: Ipv4Addr = Ipv4Addr::LOCALHOST;
/// The environment variable that hands the server its token (backend/main.go).
pub const TOKEN_ENV: &str = "KLEAN_TOKEN";
/// Random bytes in a token; it is sent as hex.
pub const TOKEN_BYTES: usize = 32;

/// What the server answers on, and what it says to show it is Klean
/// (config.AppID and config.SessionPath / config.TokenParam in the backend).
pub const HEALTH_PATH: &str = "/api/health";
pub const HEALTH_APP: &str = r#""app":"klean""#;
pub const SESSION_PATH: &str = "/api/session";
pub const TOKEN_PARAM: &str = "token";

/// How long the server may take to start, and how often it is asked.
pub const READY_TIMEOUT: Duration = Duration::from_secs(30);
pub const READY_POLL: Duration = Duration::from_millis(100);
pub const HEALTH_TIMEOUT: Duration = Duration::from_secs(1);
/// How long the server gets to stop by itself (its own grace is 3 s) before it is killed.
pub const STOP_GRACE: Duration = Duration::from_secs(6);
pub const STOP_POLL: Duration = Duration::from_millis(50);
/// The most of the server's error output kept, to show if it fails to start.
pub const STDERR_MAX: usize = 8 << 10;

/// The first window, and its size in logical pixels.
pub const MAIN_WINDOW: &str = "main";
pub const WINDOW_TITLE: &str = "Klean";
pub const WINDOW_SIZE: (f64, f64) = (1280.0, 840.0);
pub const WINDOW_MIN_SIZE: (f64, f64) = (480.0, 400.0);
/// The page shown while the server starts (desktop/loading).
pub const LOADING_PAGE: &str = "index.html";

/// Where a release's notes are; the version follows.
pub const RELEASE_PAGE: &str = "https://github.com/abdallahsoliman00/Klean/releases/tag/v";
