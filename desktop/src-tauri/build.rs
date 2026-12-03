// The app's own commands, so capabilities/ can let Klean's pages (served by
// the Go server, so a remote origin to Tauri) call them and nothing else.
const COMMANDS: &[&str] = &["check_update", "install_update", "restart_app"];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
