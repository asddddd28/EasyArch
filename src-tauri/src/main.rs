#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(target_os = "windows")]
mod picker;
#[cfg(target_os = "linux")]
#[path = "picker_linux.rs"]
mod picker;
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::Manager;

#[derive(Default)]
struct ProjectPaths(Mutex<HashSet<PathBuf>>);

fn last_project(window: &tauri::Window) -> Result<PathBuf, String> {
    Ok(window
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("last-project.json"))
}

fn atomic_write(path: &Path, contents: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Invalid destination")?;
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    temp.write_all(contents).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

fn allow(window: &tauri::Window, path: &Path) {
    window
        .state::<ProjectPaths>()
        .0
        .lock()
        .unwrap()
        .insert(path.to_owned());
}

fn allowed(window: &tauri::Window, path: &Path) -> bool {
    if window
        .state::<ProjectPaths>()
        .0
        .lock()
        .unwrap()
        .contains(path)
    {
        return true;
    }
    last_project(window)
        .ok()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|data| serde_json::from_slice::<PathBuf>(&data).ok())
        .is_some_and(|p| p == path)
}

#[tauri::command]
fn remember_project(window: tauri::Window, path: PathBuf) -> Result<(), String> {
    if !allowed(&window, &path) {
        return Err("请选择工程文件。".into());
    }
    let file = last_project(&window)?;
    std::fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
    atomic_write(
        &file,
        &serde_json::to_vec(&path).map_err(|e| e.to_string())?,
    )
}

#[tauri::command]
async fn open_project(window: tauri::Window) -> Result<Option<(PathBuf, String)>, String> {
    let Some(path) = picker::choose(&window, None, None, "json")? else {
        return Ok(None);
    };
    let contents = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    allow(&window, &path);
    Ok(Some((path, contents)))
}

#[tauri::command]
async fn save_project(
    window: tauri::Window,
    name: String,
    contents: String,
    current: Option<PathBuf>,
    save_as: bool,
) -> Result<Option<PathBuf>, String> {
    let project: serde_json::Value = serde_json::from_str(&contents).map_err(|e| e.to_string())?;
    if project["format"] != "easyarc" {
        return Err("工程格式无效。".into());
    }
    let authorized = current.as_deref().filter(|p| allowed(&window, p));
    let path = if !save_as && current.is_some() {
        authorized
            .ok_or("请使用「另存为」重新选择工程位置。")?
            .to_owned()
    } else {
        let suggested = authorized
            .and_then(Path::file_name)
            .and_then(|s| s.to_str())
            .unwrap_or(&name);
        let Some(path) = picker::choose(
            &window,
            Some(suggested),
            authorized.and_then(Path::parent),
            "json",
        )?
        else {
            return Ok(None);
        };
        path
    };
    atomic_write(&path, contents.as_bytes())?;
    allow(&window, &path);
    Ok(Some(path))
}

#[tauri::command]
async fn write_json(
    window: tauri::Window,
    name: String,
    contents: String,
) -> Result<Option<PathBuf>, String> {
    serde_json::from_str::<serde_json::Value>(&contents).map_err(|e| e.to_string())?;
    let Some(path) = picker::choose(&window, Some(&name), None, "json")? else {
        return Ok(None);
    };
    atomic_write(&path, contents.as_bytes())?;
    Ok(Some(path))
}

#[tauri::command]
async fn write_diagram(
    window: tauri::Window,
    name: String,
    format: String,
    data: String,
) -> Result<Option<PathBuf>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if !matches!(format.as_str(), "png" | "svg" | "pdf") {
        return Err("导出格式无效。".into());
    }
    let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
    const PNG_HEADER: &[u8] = &[137, 80, 78, 71, 13, 10, 26, 10];
    let valid = match format.as_str() {
        "png" => bytes.starts_with(PNG_HEADER),
        "pdf" => bytes.starts_with(b"%PDF-"),
        "svg" => bytes.starts_with(b"<svg "),
        _ => false,
    };
    if !valid {
        return Err("导出的图纸数据无效。".into());
    }
    let Some(path) = picker::choose(&window, Some(&name), None, &format)? else {
        return Ok(None);
    };
    atomic_write(&path, &bytes)?;
    Ok(Some(path))
}

#[tauri::command]
fn open_release_page() -> Result<(), String> {
    const URL: &str = "https://github.com/asddddd28/EasyArch/releases/latest";
    #[cfg(target_os = "windows")]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let mut command = std::process::Command::new("rundll32.exe");
        command
            .args(["url.dll,FileProtocolHandler", URL])
            .creation_flags(0x08000000);
        command
    };
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = std::process::Command::new("xdg-open");
        command.arg(URL);
        command
    };
    command.spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn project_title(window: tauri::Window, title: String) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())
}

#[tauri::command]
fn symbol_edit_state(
    window: tauri::WebviewWindow,
    active: bool,
    close: bool,
    state: tauri::State<AtomicBool>,
) -> Result<(), String> {
    state.store(active, Ordering::SeqCst);
    if close && !active {
        window.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(AtomicBool::new(false))
        .manage(ProjectPaths::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<AtomicBool>().load(Ordering::SeqCst) {
                    if let Some(view) = window.get_webview_window(window.label()) {
                        if view
                            .eval("window.dispatchEvent(new Event('easyarch-close-symbol'))")
                            .is_ok()
                        {
                            api.prevent_close();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_project,
            write_json,
            write_diagram,
            open_release_page,
            save_project,
            remember_project,
            project_title,
            symbol_edit_state
        ])
        .run(tauri::generate_context!())
        .expect("EasyArch desktop runtime failed");
}
