#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{io::{Read, Write}, net::{TcpListener, TcpStream}, process::{Child, Command, Stdio}, sync::Mutex, time::{Duration, Instant}};
use tauri::Manager;

struct Node(Mutex<Child>);
fn stop_node(child: &mut Child) {
    drop(child.stdin.take());
    let deadline = Instant::now() + Duration::from_secs(2);
    while Instant::now() < deadline {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) => std::thread::sleep(Duration::from_millis(25)),
            Err(_) => break,
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}
impl Drop for Node {
    fn drop(&mut self) {
        if let Ok(child) = self.0.get_mut() { stop_node(child); }
    }
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct DesktopSettings { run_in_background: bool, start_at_sign_in: bool }
impl Default for DesktopSettings {
    fn default() -> Self { Self { run_in_background: true, start_at_sign_in: true } }
}
#[tauri::command]
fn get_desktop_settings(app: tauri::AppHandle) -> Result<DesktopSettings, String> {
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join("desktop-settings.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(DesktopSettings::default()),
        Err(e) => Err(e.to_string()),
    }
}
fn apply_autostart(enabled: bool) -> Result<(), String> {
    #[cfg(all(windows, not(debug_assertions)))] {
        use winreg::{RegKey, enums::{HKEY_CURRENT_USER, KEY_SET_VALUE}};
        let key = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(
            "Software\\Microsoft\\Windows\\CurrentVersion\\Run", KEY_SET_VALUE).map_err(|e| e.to_string())?;
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            key.set_value("demOS", &format!("\"{}\" --background", exe.display())).map_err(|e| e.to_string())?;
        } else {
            match key.delete_value("demOS") {
                Ok(()) => (),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                Err(e) => return Err(e.to_string()),
            }
        }
    }
    let _ = enabled;
    Ok(())
}
#[tauri::command]
fn set_desktop_settings(app: tauri::AppHandle, run_in_background: bool, start_at_sign_in: bool) -> Result<(), String> {
    apply_autostart(start_at_sign_in)?;
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join("desktop-settings.json");
    let settings = DesktopSettings { run_in_background, start_at_sign_in };
    std::fs::write(path, serde_json::to_vec(&settings).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
/// The window title names the running version ("demOS 0.1.7") so the owner
/// can see at a glance whether an update has been installed.
fn window_title(version: &str) -> String { format!("demOS {version}") }
fn open_main_window(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(window) = app.get_webview_window("main") {
        window.show()?;
        window.set_focus()?;
    } else {
        let port = if cfg!(debug_assertions) { 3000 } else { 43179 };
        tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(format!("http://127.0.0.1:{port}/login").parse()?))
            .title(window_title(&app.package_info().version.to_string())).inner_size(1200.0, 850.0).build()?;
    }
    Ok(())
}
fn control_file(data: &std::path::Path) -> std::path::PathBuf { data.join("desktop-control.json") }
/// Ask the already-running instance to show its window: read {port, token}
/// from its control file and send `SHOW <token>` on that loopback port.
fn try_show_running(data: &std::path::Path) -> bool {
    for attempt in 0..4 {
        if attempt > 0 { std::thread::sleep(Duration::from_millis(500)); }
        let Ok(bytes) = std::fs::read(control_file(data)) else { continue };
        let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) else { continue };
        let (Some(port), Some(token)) = (parsed["port"].as_u64(), parsed["token"].as_str()) else { continue };
        if port == 0 || port > u16::MAX as u64 { continue }
        let shown = (|| -> std::io::Result<bool> {
            let mut s = TcpStream::connect_timeout(&format!("127.0.0.1:{port}").parse().unwrap(), Duration::from_millis(500))?;
            s.set_read_timeout(Some(Duration::from_secs(2)))?;
            write!(s, "SHOW {token}\n")?;
            let mut response = String::new();
            s.read_to_string(&mut response)?;
            Ok(response.starts_with("OK"))
        })();
        if shown.unwrap_or(false) { return true }
    }
    false
}
/// Loopback control listener on a random port. Only a process that can read
/// the token file in the app-data dir (same OS user) can ask this instance to
/// show its window — the file is the credential, nothing else is accepted.
fn start_control_listener(handle: tauri::AppHandle, data: &std::path::Path) -> std::io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    let token = uuid::Uuid::new_v4().to_string();
    let tmp = data.join("desktop-control.json.tmp");
    std::fs::write(&tmp, serde_json::to_vec(&serde_json::json!({ "port": port, "token": token }))?)?;
    std::fs::rename(&tmp, control_file(data))?;
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut s) = stream else { continue };
            let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
            let mut buf = [0u8; 4096];
            let Ok(n) = s.read(&mut buf) else { continue };
            let Ok(msg) = std::str::from_utf8(&buf[..n]) else { continue };
            if msg.trim_end() == format!("SHOW {token}") {
                let _ = s.write_all(b"OK\n");
                let _ = open_main_window(&handle);
            }
        }
    });
    Ok(())
}
fn main() {
    let app = tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![get_desktop_settings, set_desktop_settings])
    .on_window_event(|window, event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            if get_desktop_settings(window.app_handle().clone()).map(|s| s.run_in_background).unwrap_or(true) {
                api.prevent_close();
                let _ = window.hide();
            } else { window.app_handle().exit(0); }
        }
    }).setup(|app| {
        let data = app.path().app_data_dir()?;
        std::fs::create_dir_all(&data)?;
        // A second launch tells the running instance to show its window, then
        // exits — a tray-running node must not make the shortcut look dead.
        // --background (autostart) skips this: it never opens a window anyway.
        if !std::env::args().any(|arg| arg == "--background") && try_show_running(&data) {
            std::process::exit(0);
        }
        let port = if cfg!(debug_assertions) { 3000 } else { 43179 };
        // Refuse to attach to an existing server or another desktop instance.
        let probe = match TcpListener::bind(("127.0.0.1", port)) {
            Ok(probe) => probe,
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => { std::process::exit(0); }
            Err(e) => return Err(e.into()),
        };
        drop(probe);
        let token = uuid::Uuid::new_v4().to_string();
        let mut cmd;
        if cfg!(debug_assertions) {
            cmd = Command::new("node");
            cmd.arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../desktop/server.cjs"));
            cmd.current_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/.."));
            cmd.env("DEMOS_DESKTOP_DEV", "1");
        } else {
            let resources = app.path().resource_dir()?.join("runtime");
            cmd = Command::new(resources.join("node.exe"));
            cmd.arg(resources.join("server.cjs"));
            cmd.current_dir(&data);
        }
        let log = std::fs::OpenOptions::new().create(true).append(true).open(data.join("desktop-server.log"))?;
        cmd.env("DEMOS_DATA_DIR", &data)
            .env("DEMOS_DESKTOP_TOKEN", &token)
            .env("PORT", port.to_string())
            .stdin(Stdio::piped()).stdout(log.try_clone()?).stderr(log);
        #[cfg(windows)] {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let child = cmd.spawn()?;
        let node = Node(Mutex::new(child));
        let start = Instant::now();
        loop {
            if node.0.lock().unwrap().try_wait()?.is_some() {
                return Err("Local node exited; see desktop-server.log in the app data directory".into());
            }
            let ready = (|| -> std::io::Result<bool> {
                let mut stream = TcpStream::connect_timeout(&format!("127.0.0.1:{port}").parse().unwrap(), Duration::from_secs(1))?;
                stream.set_read_timeout(Some(Duration::from_secs(2)))?;
                write!(stream, "GET /api/desktop/node HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nx-demos-startup: {token}\r\nConnection: close\r\n\r\n")?;
                let mut response = String::new();
                stream.read_to_string(&mut response)?;
                Ok(response.to_lowercase().contains(&format!("x-demos-startup: {token}")))
            })().unwrap_or(false);
            if ready { break; }
            if start.elapsed() > Duration::from_secs(180) {
                return Err("Local node startup timed out; see desktop-server.log".into());
            }
            std::thread::sleep(Duration::from_millis(500));
        }
        app.manage(node);
        // M7c update install: when the node exits (e.g. after spawning the
        // verified installer, or on a crash), run the same quit path the
        // tray Quit uses so every binary the installer replaces is released.
        {
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(500));
                let exited = handle.try_state::<Node>()
                    .map(|node| node.0.lock().unwrap().try_wait().map(|s| s.is_some()).unwrap_or(false))
                    .unwrap_or(false);
                if exited { handle.exit(0); }
            });
        }
        // A corrupt settings file must not block startup — default on.
        apply_autostart(get_desktop_settings(app.handle().clone())
            .map(|s| s.start_at_sign_in).unwrap_or(true))?;
        // Losing the control channel must not block startup.
        let _ = start_control_listener(app.handle().clone(), &data);
        let open = tauri::menu::MenuItem::with_id(app, "open", "Open demOS", true, None::<&str>)?;
        let quit = tauri::menu::MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
        let menu = tauri::menu::Menu::with_items(app, &[&open, &quit])?;
        tauri::tray::TrayIconBuilder::new()
            .icon(tauri::include_image!("icons/icon.png"))
            .tooltip("demOS").menu(&menu)
            .on_menu_event(|app, event| match event.id.as_ref() {
                "open" => { let _ = open_main_window(app); }
                "quit" => app.exit(0),
                _ => (),
            }).build(app)?;
        if !std::env::args().any(|arg| arg == "--background") { open_main_window(app.handle())?; }
        Ok(())
    }).build(tauri::generate_context!()).expect("Unable to start demOS desktop node");
    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Ok(data) = handle.path().app_data_dir() {
                let _ = std::fs::remove_file(control_file(&data));
            }
            if let Some(node) = handle.try_state::<Node>() {
                if let Ok(mut child) = node.0.lock() { stop_node(&mut child); }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn window_title_names_the_version() {
        assert_eq!(super::window_title("0.1.7"), "demOS 0.1.7");
    }
}
