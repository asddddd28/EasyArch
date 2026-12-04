use std::ffi::OsString;
use std::os::unix::ffi::OsStringExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub fn choose(
    _window: &tauri::Window,
    name: Option<&str>,
    directory: Option<&Path>,
    extension: &str,
) -> Result<Option<PathBuf>, String> {
    let mut dialog = Command::new("zenity");
    dialog.args(["--file-selection", "--title=EasyArch"]);
    if !extension.is_empty() {
        dialog.arg(format!(
            "--file-filter={} | *.{}",
            extension.to_uppercase(),
            extension
        ));
    }
    dialog.arg("--file-filter=*");
    if let Some(name) = name {
        dialog.args(["--save", "--confirm-overwrite"]);
        let suggested = directory.unwrap_or_else(|| Path::new("")).join(name);
        let mut arg = OsString::from("--filename=");
        arg.push(suggested);
        dialog.arg(arg);
    }
    let output = dialog
        .output()
        .map_err(|e| format!("无法打开文件对话框：{e}"))?;
    match output.status.code() {
        Some(0) => {
            let mut bytes = output.stdout;
            if bytes.last() == Some(&b'\n') {
                bytes.pop();
            }
            let mut path = PathBuf::from(OsString::from_vec(bytes));
            if name.is_some() && path.extension().is_none() {
                path.set_extension(extension);
                // Zenity confirms the literal filename. Ask again with the
                // derived path if appending the suffix would overwrite it.
                if path.exists() {
                    let dir = path.parent().ok_or("无效的导出路径")?;
                    let suggested = path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .ok_or("无效的文件名")?;
                    return choose(_window, Some(suggested), Some(dir), extension);
                }
            }
            Ok(Some(path))
        }
        Some(1) => Ok(None),
        _ => Err(String::from_utf8_lossy(&output.stderr).into_owned()),
    }
}
