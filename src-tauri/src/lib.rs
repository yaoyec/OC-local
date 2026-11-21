use std::sync::OnceLock;

mod files;
mod journal;
mod open;
mod vault;

/// Grants the asset protocol read access to one user-picked vault folder.
///
/// The static allowlist in `tauri.conf.json` only covers app-owned directories; notes and images
/// live anywhere the user chooses, so the exact folder is whitelisted when it is opened instead of
/// shipping `scope: ["**"]` (which would expose the whole disk to the webview).
#[tauri::command]
fn allow_asset_dir(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri::Manager;
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("路径为空".into());
    }
    let dir = std::path::PathBuf::from(trimmed);
    if !dir.is_absolute() {
        return Err("必须是绝对路径".into());
    }
    if !dir.exists() {
        return Err("路径不存在".into());
    }
    app.asset_protocol_scope()
        .allow_directory(&dir, true)
        .map_err(|error| format!("无法授权该目录：{error}"))
}

#[cfg(target_os = "windows")]
static IS_WIN11: OnceLock<bool> = OnceLock::new();

#[cfg(target_os = "windows")]
fn is_windows_11() -> bool {
    *IS_WIN11.get_or_init(|| {
        let v = windows_version::OsVersion::current();
        v.major >= 10 && v.build >= 22000
    })
}

/// 只回答「这台机器能不能用模糊」，**不去动窗口**。
///
/// 以前前端拿 `init_blur(enabled: false)` 当探针用，于是每次打开设置都会
/// 把已经生效的 Mica 关掉（`clear_mica` + 把背景刷成不透明纸色）。
#[tauri::command]
fn blur_supported() -> bool {
    #[cfg(target_os = "windows")]
    {
        return is_windows_11();
    }

    #[cfg(target_os = "macos")]
    {
        return true;
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        false
    }
}

#[tauri::command]
fn init_blur(window: tauri::WebviewWindow, enabled: bool, is_dark: bool) -> bool {
    use tauri::webview::Color;

    #[cfg(target_os = "windows")]
    {
        if !is_windows_11() { return false; }
        if enabled {
            let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
            window_vibrancy::apply_mica(&window, None).ok();
        } else {
            window_vibrancy::clear_mica(&window).ok();
            window_vibrancy::clear_acrylic(&window).ok();
            window_vibrancy::clear_blur(&window).ok();
            let color = if is_dark { Color(28, 27, 26, 255) } else { Color(254, 252, 248, 255) };
            let _ = window.set_background_color(Some(color));
        }
        return true;
    }

    #[cfg(target_os = "macos")]
    {
        if enabled {
            let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
            window_vibrancy::apply_blur(&window, None, None, None).ok();
        } else {
            window_vibrancy::clear_vibrancy(&window).ok();
            let color = if is_dark { Color(28, 27, 26, 255) } else { Color(254, 252, 248, 255) };
            let _ = window.set_background_color(Some(color));
        }
        return true;
    }

    #[cfg(target_os = "linux")]
    return false;
}

#[tauri::command]
fn update_blur_effect(window: tauri::WebviewWindow, enabled: bool, is_dark: bool) -> bool {
    use tauri::webview::Color;

    #[cfg(target_os = "windows")]
    {
        if enabled {
            let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
            if is_windows_11() {
                window_vibrancy::apply_mica(&window, Some(is_dark)).ok();
                return true;
            } else {
                let accent = if is_dark { (28, 27, 26, 200u8) } else { (254, 252, 248, 200u8) };
                window_vibrancy::apply_acrylic(&window, Some(accent)).ok();
                return true;
            }
        } else {
            window_vibrancy::clear_mica(&window).ok();
            window_vibrancy::clear_acrylic(&window).ok();
            window_vibrancy::clear_blur(&window).ok();
            let color = if is_dark { Color(28, 27, 26, 255) } else { Color(254, 252, 248, 255) };
            let _ = window.set_background_color(Some(color));
            return false;
        }
    }

    #[cfg(target_os = "macos")]
    {
        if enabled {
            let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
            window_vibrancy::apply_blur(&window, None, None, None).ok();
            return true;
        } else {
            window_vibrancy::clear_vibrancy(&window).ok();
            let color = if is_dark { Color(28, 27, 26, 255) } else { Color(254, 252, 248, 255) };
            let _ = window.set_background_color(Some(color));
            return false;
        }
    }

    #[cfg(target_os = "linux")]
    return false;
}

/// Where a fatal startup error is written so a silent GUI crash still leaves evidence.
fn crash_log_paths() -> Vec<std::path::PathBuf> {
  let mut paths = Vec::new();
  if let Ok(local) = std::env::var("LOCALAPPDATA") {
    paths.push(std::path::Path::new(&local).join("OC Studio").join("startup-error.log"));
  }
  if let Ok(temp) = std::env::var("TEMP") {
    paths.push(std::path::Path::new(&temp).join("oc-studio-startup-error.log"));
  }
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      paths.push(dir.join("startup-error.log"));
    }
  }
  paths
}

fn write_startup_error(message: &str) {
  for path in crash_log_paths() {
    if let Some(dir) = path.parent() {
      let _ = std::fs::create_dir_all(dir);
    }
    if std::fs::write(&path, message).is_ok() {
      eprintln!("[startup] error written to {}", path.display());
      return;
    }
  }
  eprintln!("[startup] could not persist startup error");
}

/// Replaces the default panic (which is invisible in a GUI build) with a persisted log.
fn install_panic_hook() {
  std::panic::set_hook(Box::new(|info| {
    let message = format!("OC Studio failed to start:\n{info}\n");
    write_startup_error(&message);
  }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  install_panic_hook();

  // WebView2 keeps its cache in the user profile; point it somewhere explicit so a locked-down
  // machine can still surface a readable error instead of failing inside the runtime.
  if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
      let dir = std::path::Path::new(&local).join("OC Studio").join("EBWebView");
      let _ = std::fs::create_dir_all(&dir);
      // SAFETY: called once before any thread reads the environment.
      unsafe { std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &dir) };
    }
  }

  tauri::Builder::default()
    .plugin(tauri_plugin_clipboard_manager::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        // Dev logging is best-effort: a read-only sandbox may deny the log directory, and that must
        // not stop the app from starting.
        if let Err(error) = app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        ) {
          eprintln!("[setup] log plugin skipped: {error}");
        }
      }

      use tauri::Manager;
      if let Some(window) = app.get_webview_window("main") {
        use tauri::webview::Color;
        let _ = window.set_background_color(Some(Color(254, 252, 248, 255)));
      }

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      update_blur_effect,
      init_blur,
      blur_supported,
      open::open_external,
      allow_asset_dir,
      vault::vault_probe,
      vault::vault_scan,
      vault::vault_write_texts,
      vault::vault_write_bytes,
      vault::vault_import_file,
      vault::vault_read_bytes,
      vault::vault_move,
      vault::vault_remove,
      vault::vault_mkdir,
      vault::vault_exists,
      journal::journal_append,
      journal::journal_tail,
      files::save_text
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
