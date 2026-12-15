// SPDX-License-Identifier: GPL-3.0-or-later
//! The part of ScrollTheConvo a sandboxed Sunbird plugin can't do: write files, download media
//! next to an HTML export, and have an installed Chromium draw the page as an image.
//! Calls come in on Discord's threads, so the work runs on its own and `stc_status` reports it.

use std::{
    env,
    ffi::c_void,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread,
};

type Reply = unsafe extern "C" fn(*mut c_void, *const u8, usize);
type Result<T> = std::result::Result<T, String>;

const BROWSERS: [&str; 8] = [
    "chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "brave-browser", "brave",
    "microsoft-edge", "microsoft-edge-stable",
];
const WIDTH: u32 = 800;

/// `busy`, `done\t<path>\t<failed downloads>` or `error\t<message>`.
static STATUS: Mutex<String> = Mutex::new(String::new());

fn set_status(status: String) {
    *STATUS.lock().unwrap_or_else(|e| e.into_inner()) = status;
}

#[no_mangle]
pub extern "C" fn sunbird_native_init(_api: *const c_void) -> i32 {
    0
}

/// # Safety
/// `arg` points at `len` readable bytes, as Sunbird's `native.call` passes.
#[no_mangle]
pub unsafe extern "C" fn stc_start(arg: *const u8, len: usize, _: Reply, _: *mut c_void) {
    let job = text(arg, len);
    set_status("busy".into());
    thread::spawn(move || {
        let result = std::panic::catch_unwind(|| run(&job)).unwrap_or_else(|_| Err("the native library crashed".into()));
        set_status(match result {
            Ok((path, failed)) => format!("done\t{}\t{failed}", path.display()),
            Err(message) => format!("error\t{message}"),
        });
    });
}

/// # Safety
/// `reply` and `slot` are what Sunbird's `native.call` passes.
#[no_mangle]
pub unsafe extern "C" fn stc_status(_: *const u8, _: usize, reply: Reply, slot: *mut c_void) {
    let status = STATUS.lock().unwrap_or_else(|e| e.into_inner()).clone();
    reply(slot, status.as_ptr(), status.len());
}

/// Opens a file this library saved.
///
/// # Safety
/// As [`stc_start`].
#[no_mangle]
pub unsafe extern "C" fn stc_open(arg: *const u8, len: usize, _: Reply, _: *mut c_void) {
    let path = text(arg, len);
    thread::spawn(move || command("xdg-open").arg(path).status());
}

unsafe fn text(arg: *const u8, len: usize) -> String {
    if arg.is_null() {
        return String::new();
    }
    String::from_utf8_lossy(std::slice::from_raw_parts(arg, len)).into_owned()
}

/// A quiet child process without Sunbird's loader, which Discord itself runs under.
fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    command.env_remove("LD_PRELOAD").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

/// `job`: format, folder, name, then `url\tfile` lines, an empty line and the page.
fn run(job: &str) -> Result<(PathBuf, usize)> {
    let mut lines = job.splitn(4, '\n');
    let mut next = || lines.next().ok_or("incomplete job");
    let (format, folder, name, rest) = (next()?, next()?, next()?, next()?);
    // Without downloads the empty line comes first
    let (assets, html) = rest.strip_prefix('\n').map(|html| ("", html)).or_else(|| rest.split_once("\n\n")).ok_or("incomplete job")?;

    let folder = folder_path(folder)?;
    fs::create_dir_all(&folder).map_err(|e| format!("{}: {e}", folder.display()))?;
    let path = folder.join(format!("{name}.{format}"));
    if format != "html" {
        return screenshot(&folder, name, html, &path).map(|()| (path, 0));
    }

    let mut failed = 0;
    let media = folder.join(format!("{name}_files"));
    for (url, file) in assets.lines().filter_map(|line| line.split_once('\t')) {
        fs::create_dir_all(&media).map_err(|e| format!("{}: {e}", media.display()))?;
        let target = media.join(Path::new(file).file_name().ok_or("bad file name")?);
        // No -L: Discord's CDN doesn't redirect, and another host shouldn't be reached
        let ok = command("curl").args(["-fsS", "--proto", "=https", "--max-time", "300", "-o"]).arg(&target).arg("--").arg(url).status();
        if !ok.is_ok_and(|status| status.success()) {
            let _ = fs::remove_file(&target); // the page falls back to the online link
            failed += 1;
        }
    }
    fs::write(&path, html).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok((path, failed))
}

fn folder_path(setting: &str) -> Result<PathBuf> {
    if !setting.is_empty() {
        let path = PathBuf::from(setting);
        return if path.is_absolute() { Ok(path) } else { Err(format!("The save folder must be a full path, not {setting}")) };
    }
    let found = command("xdg-user-dir").arg("PICTURES").stdout(Stdio::piped()).output().ok();
    let found = found.map(|out| PathBuf::from(String::from_utf8_lossy(&out.stdout).trim())).filter(|path| path.is_absolute());
    found.or_else(|| env::var_os("HOME").map(|home| Path::new(&home).join("Pictures"))).ok_or("No Pictures folder found, set one in the settings".into())
}

fn browser() -> Result<PathBuf> {
    let path = env::var_os("PATH").unwrap_or_default();
    let dirs: Vec<_> = env::split_paths(&path).collect();
    BROWSERS
        .iter()
        .flat_map(|name| dirs.iter().map(move |dir| dir.join(name)))
        .find(|path| path.is_file())
        .ok_or("Images need Chromium, Chrome, Brave or Edge. Install one, or switch the format to HTML".into())
}

fn screenshot(folder: &Path, name: &str, html: &str, out: &Path) -> Result<()> {
    let browser = browser()?;
    // Inside the save folder, since Snap browsers can't read /tmp
    let work = folder.join(format!("{name}_tmp"));
    fs::create_dir(&work).map_err(|e| format!("{}: {e}", work.display()))?;
    let result = draw(&browser, &work, html, out);
    let _ = fs::remove_dir_all(&work);
    result
}

fn draw(browser: &Path, work: &Path, html: &str, out: &Path) -> Result<()> {
    let page = work.join("page.html");
    let measure = "<script>onload=()=>document.documentElement.dataset.height=document.documentElement.scrollHeight</script>";
    fs::write(&page, format!("{html}{measure}")).map_err(|e| format!("{}: {e}", page.display()))?;

    let chromium = |height: u32| {
        let mut command = command("timeout");
        command.arg("90").arg(browser).args(["--headless", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--virtual-time-budget=15000"]);
        command.arg(format!("--user-data-dir={}", work.join("profile").display())).arg(format!("--window-size={WIDTH},{height}"));
        command
    };

    // First pass: how tall is the page with all its images loaded?
    let dump = chromium(600).arg("--dump-dom").arg(&page).stdout(Stdio::piped()).output().map_err(|e| e.to_string())?;
    let height = page_height(&String::from_utf8_lossy(&dump.stdout)).ok_or("The browser couldn't draw the page")?;
    // shortcut: one image of at most 32000px, split it into several if longer selections are needed
    if height > 32000 {
        return Err(format!("Selection too tall ({height}px, max 32000px). Select fewer messages or use HTML"));
    }
    let scale = if height <= 16000 { 2 } else { 1 };
    chromium(height).arg(format!("--force-device-scale-factor={scale}")).arg(format!("--screenshot={}", out.display())).arg(&page).status().map_err(|e| e.to_string())?;
    if out.is_file() { Ok(()) } else { Err("The browser couldn't save the image".into()) }
}

/// The attribute sits on the root tag, so the first match is ours and not a message's text.
fn page_height(dom: &str) -> Option<u32> {
    let (_, after) = dom.split_once("data-height=\"")?;
    after.split('"').next()?.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_relative_folders() {
        assert!(folder_path("Pictures").is_err());
        assert_eq!(folder_path("/tmp/x").unwrap(), Path::new("/tmp/x"));
    }

    #[test]
    fn reads_the_root_height() {
        assert_eq!(page_height("<html data-height=\"812\"><p>data-height=\"9\"</p>"), Some(812));
        assert_eq!(page_height("<html><p>hi</p>"), None);
    }

    #[test]
    fn saves_html_and_counts_failed_downloads() {
        let dir = env::temp_dir().join(format!("stc-test-{}", std::process::id()));
        let job = |assets: &str| format!("html\n{}\npage\n{assets}\n<p>a\n\nb</p>", dir.display());
        assert_eq!(run(&job("")).unwrap().1, 0);
        assert_eq!(fs::read_to_string(dir.join("page.html")).unwrap(), "<p>a\n\nb</p>");
        // .invalid never resolves, and the name can't leave the media folder
        assert_eq!(run(&job("https://x.invalid/a\t../../a.png\n")).unwrap().1, 1);
        assert_eq!(fs::read_dir(dir.join("page_files")).unwrap().count(), 0);
        fs::remove_dir_all(dir).unwrap();
    }
}
