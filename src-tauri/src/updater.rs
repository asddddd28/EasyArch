use semver::Version;
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::Manager;

const RELEASES: &str = "https://github.com/asddddd28/EasyArch/releases/download";

struct Package {
    dir: tempfile::TempDir,
    name: String,
    digest: String,
    version: String,
}

#[derive(Default)]
pub struct UpdateState(Mutex<Option<Package>>);

#[cfg(windows)]
fn system32() -> Result<PathBuf, String> {
    Ok(
        PathBuf::from(std::env::var_os("SystemRoot").ok_or("无法定位 Windows 系统目录")?)
            .join("System32"),
    )
}
pub fn curl() -> Result<Command, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new(system32()?.join("curl.exe"));
        cmd.creation_flags(0x08000000);
        Ok(cmd)
    }
    #[cfg(target_os = "linux")]
    {
        Ok(Command::new("/usr/bin/curl"))
    }
}

fn upgrade_version(candidate: &str, current: &str) -> Result<(), String> {
    let to = Version::parse(candidate).map_err(|_| "无效的更新版本")?;
    let from = Version::parse(current).map_err(|_| "无效的当前版本")?;
    if !to.pre.is_empty() || !to.build.is_empty() || to <= from {
        return Err("请选择比当前版本更新的正式版".into());
    }
    Ok(())
}

#[cfg(windows)]
fn installed_msi() -> bool {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::ApplicationInstallationAndServicing::{
        MsiLocateComponentW, INSTALLSTATE_LOCAL,
    };
    let id: Vec<_> = "{F308EB72-87B1-40E8-BA22-AE7FE388171D}"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut buf = vec![0u16; 32768];
    let mut len = buf.len() as u32;
    let state = unsafe { MsiLocateComponentW(id.as_ptr(), buf.as_mut_ptr(), &mut len) };
    if state != INSTALLSTATE_LOCAL || len as usize >= buf.len() {
        return false;
    }
    let registered = PathBuf::from(std::ffi::OsString::from_wide(&buf[..len as usize]));
    match (
        registered.canonicalize(),
        std::env::current_exe().and_then(fs::canonicalize),
    ) {
        (Ok(a), Ok(b)) => a
            .to_string_lossy()
            .eq_ignore_ascii_case(&b.to_string_lossy()),
        _ => false,
    }
}

fn asset_name(version: &str) -> String {
    #[cfg(windows)]
    {
        format!(
            "EasyArch-{version}-windows-x64.{}",
            if installed_msi() { "msi" } else { "exe" }
        )
    }
    #[cfg(target_os = "linux")]
    {
        format!("easyarch_{version}_amd64.deb")
    }
}

fn download(url: &str, target: &Path, limit: &str) -> Result<(), String> {
    let status = curl()?
        .args([
            "--disable",
            "--fail",
            "--silent",
            "--location",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--max-redirs",
            "5",
            "--connect-timeout",
            "12",
            "--max-time",
            "180",
            "--max-filesize",
            limit,
            "--output",
        ])
        .arg(target)
        .arg(url)
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!(
            "无法下载更新文件（curl {}），请检查网络后重试",
            status.code().unwrap_or(-1)
        ));
    }
    Ok(())
}

fn expected_digest(manifest: &str, name: &str) -> Result<String, String> {
    let mut matches = manifest.lines().filter_map(|line| {
        let mut fields = line.split_whitespace();
        let digest = fields.next()?;
        (fields.next() == Some(name)
            && fields.next().is_none()
            && digest.len() == 64
            && digest.bytes().all(|c| c.is_ascii_hexdigit()))
        .then(|| digest.to_ascii_lowercase())
    });
    let digest = matches.next().ok_or("校验清单缺少对应的安装包")?;
    if matches.next().is_some() {
        return Err("校验清单存在重复条目".into());
    }
    Ok(digest)
}
fn verify(path: &Path, digest: &str) -> Result<(), String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    std::io::copy(&mut file, &mut hash).map_err(|e| e.to_string())?;
    if format!("{:x}", hash.finalize()) != digest {
        return Err("下载文件的 SHA-256 校验失败，请重新下载".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn prepare_update(app: tauri::AppHandle, version: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        upgrade_version(&version, env!("CARGO_PKG_VERSION"))?;
        let state = app.state::<UpdateState>();
        let mut slot = state.0.try_lock().map_err(|_| "更新操作正在进行")?;
        let name = asset_name(&version);
        let dir = tempfile::Builder::new()
            .prefix("easyarch-update-")
            .tempdir()
            .map_err(|e| e.to_string())?;
        let base = format!("{RELEASES}/v{version}");
        let manifest = dir.path().join("SHA256SUMS.txt");
        download(&format!("{base}/SHA256SUMS.txt"), &manifest, "65536")?;
        let digest = expected_digest(
            &fs::read_to_string(manifest).map_err(|e| e.to_string())?,
            &name,
        )?;
        let path = dir.path().join(&name);
        download(&format!("{base}/{name}"), &path, "134217728")?;
        verify(&path, &digest)?;
        *slot = Some(Package {
            dir,
            name: name.clone(),
            digest,
            version,
        });
        Ok(name)
    })
    .await
    .map_err(|_| "下载更新失败".to_owned())?
}

#[cfg(windows)]
fn install(package: &Package) -> Result<(), String> {
    let path = package.dir.path().join(&package.name);
    if package.name.ends_with(".msi") {
        Command::new(system32()?.join("msiexec.exe"))
            .arg("/i")
            .arg(path)
            .arg("/norestart")
            .spawn()
            .map_err(|e| format!("无法启动 Windows Installer：{e}"))?;
        return Ok(());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let parent = exe.parent().ok_or("无法定位程序目录")?;
    let stage = tempfile::Builder::new()
        .prefix(".easyarch-update-")
        .tempdir_in(parent)
        .map_err(|e| format!("便携版目录不可写：{e}"))?;
    let next = stage.path().join("new.exe");
    let old = stage.path().join("previous.exe");
    fs::copy(path, &next).map_err(|e| e.to_string())?;
    verify(&next, &package.digest)?;
    fs::rename(&exe, &old).map_err(|e| format!("无法替换运行中的便携版：{e}"))?;
    if let Err(e) = fs::rename(&next, &exe) {
        if fs::rename(&old, &exe).is_err() {
            return Err(format!("请从 {} 恢复 previous.exe", stage.keep().display()));
        }
        return Err(format!("无法替换便携版：{e}"));
    }
    // Keep the previous executable available until Windows releases its image.
    let backup = stage.keep();
    Command::new(&exe).spawn().map_err(|e| {
        format!(
            "更新已写入，请重新打开 {}。上一版位于 {}：{e}",
            exe.display(),
            backup.display()
        )
    })?;
    Ok(())
}

#[cfg(target_os = "linux")]
fn install(package: &Package) -> Result<(), String> {
    let status = Command::new("/usr/bin/pkexec")
        .args(["/usr/bin/apt-get", "install", "-y"])
        .arg(package.dir.path().join(&package.name))
        .status()
        .map_err(|e| format!("无法启动系统安装服务：{e}"))?;
    if !status.success() {
        return Err(format!(
            "系统安装已取消或失败（退出码 {}）",
            status.code().unwrap_or(-1)
        ));
    }
    Command::new("/usr/bin/easyarch")
        .spawn()
        .map_err(|e| format!("已安装，请手动重新打开 EasyArch：{e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, version: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<UpdateState>();
        let mut slot = state.0.try_lock().map_err(|_| "更新操作正在进行")?;
        let package = slot
            .as_ref()
            .filter(|p| p.version == version)
            .ok_or("请先下载对应版本")?;
        verify(&package.dir.path().join(&package.name), &package.digest)?;
        install(package)?;
        let completed = slot.take().unwrap();
        if completed.name.ends_with(".msi") {
            let _ = completed.dir.keep();
        }
        app.exit(0);
        Ok(())
    })
    .await
    .map_err(|_| "安装更新失败".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checks_version_and_matching_package() {
        for bad in ["0.9.1", "0.9.0", "1.0.0-beta.1", "1.0.0/x", "01.3.0"] {
            assert!(upgrade_version(bad, "0.9.1").is_err());
        }
        assert!(upgrade_version("0.10.0", "0.9.1").is_ok());
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sample");
        fs::write(&p, b"abc").unwrap();
        let hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        let manifest = format!("{hash}  sample\n");
        let value = expected_digest(&manifest, "sample").unwrap();
        verify(&p, &value).unwrap();
        fs::write(&p, b"bad").unwrap();
        assert!(verify(&p, &value).is_err());
        assert!(expected_digest(&manifest, "other").is_err());
        assert!(expected_digest(&manifest.repeat(2), "sample").is_err());
    }
}
