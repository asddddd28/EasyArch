#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(target_os = "windows")]
mod picker;
#[cfg(target_os = "linux")]
#[path = "picker_linux.rs"]
mod picker;
mod updater;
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
async fn export_skill(window: tauri::Window) -> Result<Option<PathBuf>, String> {
    let name = concat!("EasyArch-", env!("CARGO_PKG_VERSION"), "-skill.zip");
    let Some(path) = picker::choose(&window, Some(name), None, "zip")? else {
        return Ok(None);
    };
    atomic_write(
        &path,
        include_bytes!(concat!(env!("OUT_DIR"), "/easyarch-skill.zip")),
    )?;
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
async fn latest_release_tag() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut command = updater::curl()?;
        // Read GitHub's first redirect, without downloading a release or following links.
        let output = command
            .args([
                "--disable",
                "--silent",
                "--head",
                "--max-time",
                "12",
                "--output",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
                "--write-out",
                "%{http_code} %{redirect_url}",
                "https://github.com/asddddd28/EasyArch/releases/latest",
            ])
            .output()
            .map_err(|_| "无法启动系统网络工具 curl")?;
        if !output.status.success() {
            return Err(match output.status.code() {
                Some(28) => "访问 GitHub 发布页超时",
                _ => "无法连接 GitHub 发布页，请检查网络或代理",
            }
            .to_owned());
        }
        let response = String::from_utf8_lossy(&output.stdout);
        let (status, location) = response
            .trim()
            .split_once(' ')
            .unwrap_or((response.trim(), ""));
        if !matches!(status, "301" | "302" | "303" | "307" | "308") {
            return Err(format!("GitHub 发布页返回 HTTP {status}"));
        }
        location
            .strip_prefix("https://github.com/asddddd28/EasyArch/releases/tag/")
            .filter(|tag| !tag.is_empty() && !tag.contains('/'))
            .map(str::to_owned)
            .ok_or_else(|| "GitHub 发布页未返回版本标签".to_owned())
    })
    .await
    .map_err(|_| "读取 GitHub 发布页失败".to_owned())?
}

#[tauri::command]
fn open_release_page() -> Result<(), String> {
    open_web_link("https://github.com/asddddd28/EasyArch/releases/latest".into())
}

#[tauri::command]
async fn pick_link_file(window: tauri::Window) -> Result<Option<PathBuf>, String> {
    picker::choose(&window, None, None, "")
}

#[tauri::command]
fn open_file_link(url: String) -> Result<(), String> {
    let url = tauri::Url::parse(&url).map_err(|_| "文件地址无效")?;
    if url.scheme() != "file"
        || url.host().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path().starts_with("//")
    {
        return Err("请选择本机上的文件".into());
    }
    let path = url.to_file_path().map_err(|_| "文件路径不适用于当前系统")?;
    #[cfg(windows)]
    if !matches!(path.components().next(), Some(std::path::Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_)))
    {
        return Err("请选择本机磁盘上的文件".into());
    }
    if !path.is_absolute() || !path.is_file() {
        return Err(format!(
            "找不到文件：{}。可右键编辑链接并重新选择。",
            path.display()
        ));
    }
    let target = path.to_str().ok_or("文件路径编码无效")?;
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::{
            AssocIsDangerous, SHOpenWithDialog, OAIF_EXEC, OPENASINFO,
        };
        let wide: Vec<_> = target.encode_utf16().chain(Some(0)).collect();
        if unsafe { AssocIsDangerous(wide.as_ptr()) } != 0 {
            let info = OPENASINFO {
                pcszFile: wide.as_ptr(),
                pcszClass: std::ptr::null(),
                oaifInFlags: OAIF_EXEC,
            };
            let result = unsafe { SHOpenWithDialog(std::ptr::null_mut(), &info) };
            if result < 0 && result != 0x800704c7u32 as i32 {
                return Err("无法选择打开文件的应用".into());
            }
            return Ok(());
        }
    }
    open_target(target)
}

#[tauri::command]
fn open_web_link(url: String) -> Result<(), String> {
    let url = tauri::Url::parse(&url).map_err(|_| "链接地址无效")?;
    if !matches!(url.scheme(), "https" | "http")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("仅支持 HTTP 或 HTTPS 网页地址".into());
    }
    open_target(url.as_str())
}

fn open_target(target: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        let target: Vec<_> = target.encode_utf16().chain(Some(0)).collect();
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                std::ptr::null(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        if result as isize <= 32 {
            return Err("系统未能打开链接，请检查默认应用".into());
        }
    }
    #[cfg(target_os = "linux")]
    std::process::Command::new("xdg-open")
        .arg(target)
        .spawn()
        .map_err(|e| e.to_string())?;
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
        .manage(updater::UpdateState::default())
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
            export_skill,
            latest_release_tag,
            open_release_page,
            open_web_link,
            pick_link_file,
            open_file_link,
            updater::prepare_update,
            updater::install_update,
            save_project,
            remember_project,
            project_title,
            symbol_edit_state
        ])
        .run(tauri::generate_context!())
        .expect("EasyArch desktop runtime failed");
}
