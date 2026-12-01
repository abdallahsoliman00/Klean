//! The Go server behind the window: started with the app on a free port with
//! a fresh token, and stopped with it.
//!
//! The server holds the other end of its stdin (--managed): closing it asks
//! the server to stop, saving the replies it is writing. If this app dies
//! instead, the pipe closes all the same, so the server never outlives it.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Instant;

use crate::config;

pub struct Sidecar {
    child: Mutex<Option<Child>>,
    port: u16,
    token: String,
    /// The start of what the server wrote to stderr, to explain a failed start.
    stderr: Arc<Mutex<String>>,
}

/// A port nobody listens on right now. The server takes it a moment later.
pub fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind((config::HOST, 0))?.local_addr()?.port())
}

/// Where the server's pages are, e.g. "http://127.0.0.1:51234".
pub fn origin(port: u16) -> String {
    format!("http://{}:{port}", config::HOST)
}

impl Sidecar {
    /// Starts the server on port.
    pub fn start(port: u16) -> Result<Self, String> {
        let exe = server_path().map_err(|e| format!("Can't find Klean's server: {e}"))?;
        let token = new_token()?;
        let mut cmd = Command::new(&exe);
        cmd.args([
            "--managed",
            "--host",
            &config::HOST.to_string(),
            "--port",
            &port.to_string(),
        ])
        .env(config::TOKEN_ENV, &token)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
        hide_console(&mut cmd);
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Can't start Klean's server ({}): {e}", exe.display()))?;

        let stderr = Arc::new(Mutex::new(String::new()));
        if let Some(pipe) = child.stderr.take() {
            keep_stderr(pipe, stderr.clone());
        }
        Ok(Self {
            child: Mutex::new(Some(child)),
            port,
            token,
            stderr,
        })
    }

    /// Waits until the server answers, or says why it never will.
    pub fn wait_ready(&self) -> Result<(), String> {
        let deadline = Instant::now() + config::READY_TIMEOUT;
        loop {
            if let Some(status) = self.exited() {
                let output = self.stderr.lock().unwrap().trim().to_string();
                return Err(format!("Klean's server stopped ({status}).\n\n{output}"));
            }
            if is_up(self.port) {
                return Ok(());
            }
            if Instant::now() > deadline {
                return Err("Klean's server didn't start in time.".into());
            }
            thread::sleep(config::READY_POLL);
        }
    }

    /// The page that hands the window its token and goes on to the UI.
    pub fn session_url(&self) -> String {
        format!(
            "{}{}?{}={}",
            origin(self.port),
            config::SESSION_PATH,
            config::TOKEN_PARAM,
            self.token
        )
    }

    /// Asks the server to stop, and kills it if it doesn't in time.
    pub fn stop(&self) {
        let Some(mut child) = self.child.lock().unwrap().take() else {
            return;
        };
        drop(child.stdin.take());
        let deadline = Instant::now() + config::STOP_GRACE;
        while Instant::now() < deadline {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(config::STOP_POLL);
        }
        let _ = child.kill();
        let _ = child.wait();
    }

    /// How the server ended, if it has.
    fn exited(&self) -> Option<std::process::ExitStatus> {
        let mut child = self.child.lock().unwrap();
        child.as_mut()?.try_wait().ok().flatten()
    }
}

/// The server sits beside this executable, as Tauri bundles an externalBin.
fn server_path() -> std::io::Result<PathBuf> {
    let name = format!("{}{}", config::SERVER_NAME, std::env::consts::EXE_SUFFIX);
    Ok(std::env::current_exe()?.with_file_name(name))
}

fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; config::TOKEN_BYTES];
    getrandom::fill(&mut bytes).map_err(|e| format!("Can't make a token: {e}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Reads the server's stderr as it comes, keeping the first STDERR_MAX bytes.
fn keep_stderr(mut pipe: impl Read + Send + 'static, into: Arc<Mutex<String>>) {
    thread::spawn(move || {
        let mut buf = [0u8; 1024];
        while let Ok(n @ 1..) = pipe.read(&mut buf) {
            let mut kept = into.lock().unwrap();
            if kept.len() < config::STDERR_MAX {
                kept.push_str(&String::from_utf8_lossy(&buf[..n]));
            }
        }
    });
}

/// Whether Klean's server answers on port. A bare HTTP/1.0 request, so no
/// HTTP client is needed for this one question.
fn is_up(port: u16) -> bool {
    let ask = || -> std::io::Result<String> {
        let addr = SocketAddr::from((config::HOST, port));
        let mut conn = TcpStream::connect_timeout(&addr, config::HEALTH_TIMEOUT)?;
        conn.set_read_timeout(Some(config::HEALTH_TIMEOUT))?;
        write!(conn, "GET {} HTTP/1.0\r\n\r\n", config::HEALTH_PATH)?;
        let mut reply = String::new();
        conn.read_to_string(&mut reply)?;
        Ok(reply)
    };
    ask().is_ok_and(|reply| reply.contains(" 200 ") && reply.contains(config::HEALTH_APP))
}

/// A console program started from a windowed app gets a console window of
/// its own on Windows; this one runs unseen.
#[cfg(windows)]
fn hide_console(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console(_: &mut Command) {}
