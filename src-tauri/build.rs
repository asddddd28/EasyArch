fn main() {
    println!("cargo:rerun-if-changed=../web");
    println!("cargo:rerun-if-changed=../skills/easyarch");
    println!("cargo:rerun-if-changed=../packaging/skill.py");
    let archive =
        std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("easyarch-skill.zip");
    let status = std::process::Command::new(if cfg!(windows) { "python" } else { "python3" })
        .arg("../packaging/skill.py")
        .arg(archive)
        .status()
        .expect("Python 3 is required to package the EasyArch Skill");
    assert!(status.success(), "Packaging the EasyArch Skill failed");
    tauri_build::build()
}
