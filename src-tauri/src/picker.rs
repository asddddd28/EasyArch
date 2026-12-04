use std::{
    ffi::OsString,
    os::windows::ffi::{OsStrExt, OsStringExt},
    path::{Path, PathBuf},
};
use windows_sys::Win32::UI::Controls::Dialogs::*;

pub fn choose(
    window: &tauri::Window,
    name: Option<&str>,
    directory: Option<&Path>,
    extension: &str,
) -> Result<Option<PathBuf>, String> {
    let mut file = vec![0u16; 32768];
    if let Some(name) = name {
        for (dst, src) in file.iter_mut().take(255).zip(name.encode_utf16()) {
            *dst = src;
        }
    }
    let filter: Vec<_> = if extension.is_empty() {
        "所有文件 (*.*)\0*.*\0\0".to_owned()
    } else {
        format!(
            "EasyArch {} (*.{})\0*.{}\0\0",
            extension.to_uppercase(),
            extension,
            extension
        )
    }
    .encode_utf16()
    .collect();
    let ext: Vec<_> = extension.encode_utf16().chain(Some(0)).collect();
    let flags = OFN_EXPLORER
        | OFN_NOCHANGEDIR
        | OFN_PATHMUSTEXIST
        | if name.is_some() {
            OFN_OVERWRITEPROMPT
        } else {
            OFN_FILEMUSTEXIST
        };
    let initial_dir = directory.map(|d| {
        d.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    });
    let mut options = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: window.hwnd().map_err(|e| e.to_string())?.0,
        lpstrInitialDir: initial_dir
            .as_ref()
            .map_or(std::ptr::null(), |s| s.as_ptr()),
        lpstrFilter: filter.as_ptr(),
        lpstrDefExt: if extension.is_empty() {
            std::ptr::null()
        } else {
            ext.as_ptr()
        },
        lpstrFile: file.as_mut_ptr(),
        nMaxFile: file.len() as u32,
        Flags: flags,
        ..Default::default()
    };
    // All UTF-16 buffers outlive the synchronous common-dialog call.
    let ok = unsafe {
        if name.is_some() {
            GetSaveFileNameW(&mut options)
        } else {
            GetOpenFileNameW(&mut options)
        }
    };
    if ok == 0 {
        let error = unsafe { CommDlgExtendedError() };
        return if error == 0 {
            Ok(None)
        } else {
            Err(format!("File dialog error {error}"))
        };
    }
    let len = file.iter().position(|c| *c == 0).unwrap_or(file.len());
    Ok(Some(OsString::from_wide(&file[..len]).into()))
}
