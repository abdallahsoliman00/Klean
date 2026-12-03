//! Klean in its own window: starts the Go server (sidecar.rs), shows its UI,
//! and stops the server when the last window closes.

// No console window next to the app on Windows, in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod sidecar;
mod update;
mod window;

use std::thread;

use tauri::{Manager, RunEvent};

use sidecar::Sidecar;

fn main() {
    tauri::Builder::default()
        // first, so a second launch only brings this one forward
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            window::focus_main(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            update::check_update,
            update::install_update,
            update::restart_app
        ])
        .setup(|app| {
            app.manage(window::StartError::default());
            let port = sidecar::free_port()?;
            let main = window::create_main(app.handle(), sidecar::origin(port))?;
            match Sidecar::start(port) {
                Ok(server) => {
                    app.manage(server);
                    let app = app.handle().clone();
                    // waiting here would hold up the window, so wait aside
                    thread::spawn(move || {
                        let server = app.state::<Sidecar>();
                        match server.wait_ready() {
                            Ok(()) => match server.session_url().parse() {
                                Ok(url) => {
                                    let _ = main.navigate(url);
                                }
                                Err(e) => window::show_error(&main, &e.to_string()),
                            },
                            Err(e) => window::show_error(&main, &e),
                        }
                    });
                }
                Err(e) => window::show_error(&main, &e),
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while starting Klean")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                update::stop_server(app);
            }
        });
}
