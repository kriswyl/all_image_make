#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  run_app();
}

use std::{
  io::{Read, Write},
  net::{SocketAddr, TcpStream},
  sync::atomic::{AtomicI32, Ordering},
  sync::{Arc, Mutex},
  thread,
  time::{Duration, Instant},
};
use tauri::{Emitter, Manager, RunEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_shell::{
  process::{CommandChild, CommandEvent},
  ShellExt,
};

const BACKEND_PORT: u16 = {
  let bytes = env!("BRAND_BACKEND_PORT").as_bytes();
  let mut port = 0;
  let mut i = 0;
  while i < bytes.len() {
    port = port * 10 + (bytes[i] - b'0') as u16;
    i += 1;
  }
  port
};
const BACKEND_START_TIMEOUT_MS: u64 = 30_000;
const SIDECAR_NOT_EXITED: i32 = i32::MIN;

/// 端口上应答的是谁
enum PortOwner {
  /// 本应用后端的 /api/health 在应答（版本号只用于日志）
  OurBackend(String),
  /// 能连上，但不是本应用的接口
  SomeoneElse,
  /// 没人应答，端口可用
  Free,
}

fn loopback() -> SocketAddr {
  SocketAddr::from(([127, 0, 0, 1], BACKEND_PORT))
}

fn port_open(timeout: Duration) -> bool {
  TcpStream::connect_timeout(&loopback(), timeout).is_ok()
}

/// 用一条裸 HTTP 请求读回环上的 /api/health 响应体。
/// 只为判断“端口上回答的是不是本应用的后端”，不值得为此引入 HTTP 客户端依赖。
fn probe_health(timeout: Duration) -> Option<String> {
  let mut stream = TcpStream::connect_timeout(&loopback(), timeout).ok()?;
  let _ = stream.set_read_timeout(Some(timeout));
  let _ = stream.set_write_timeout(Some(timeout));
  stream
    .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
    .ok()?;
  let mut raw = Vec::new();
  // 服务端会主动关闭连接；read_to_end 可能以 WouldBlock 收尾，已读到的内容依然有效
  let _ = stream.read_to_end(&mut raw);
  let text = String::from_utf8_lossy(&raw).into_owned();
  Some(match text.split_once("\r\n\r\n") {
    Some((_, body)) => body.to_string(),
    None => text,
  })
}

/// 本应用健康检查的形状：{"ok":true,"data":{"status":"ok","version":"…"}}
fn our_backend_version(body: &str) -> Option<String> {
  let (_, rest) = body.split_once("\"version\":\"")?;
  let (version, _) = rest.split_once('"')?;
  body.contains("\"status\":\"ok\"").then(|| version.to_string())
}

fn inspect_port() -> PortOwner {
  if !port_open(Duration::from_millis(300)) {
    return PortOwner::Free;
  }
  match probe_health(Duration::from_millis(1500))
    .as_deref()
    .and_then(our_backend_version)
  {
    Some(version) => PortOwner::OurBackend(version),
    None => PortOwner::SomeoneElse,
  }
}

#[derive(Default)]
struct BackendState {
  child: Mutex<Option<CommandChild>>,
  stopping: std::sync::atomic::AtomicBool,
}

/// sidecar 启动期的诊断线索：退出码与 stderr 尾部若干行，
/// 用于后端起不来时向用户说明原因而不是无声 abort。
struct StartupTrace {
  exit_code: AtomicI32,
  stderr_tail: Mutex<Vec<String>>,
}

impl StartupTrace {
  fn new() -> Self {
    Self {
      exit_code: AtomicI32::new(SIDECAR_NOT_EXITED),
      stderr_tail: Mutex::new(Vec::new()),
    }
  }

  fn record_exit(&self, code: i32) {
    self.exit_code.store(code, Ordering::SeqCst);
  }

  fn exit_code(&self) -> i32 {
    self.exit_code.load(Ordering::SeqCst)
  }

  fn record_stderr(&self, line: String) {
    let mut tail = self.stderr_tail.lock().unwrap();
    tail.push(line);
    let overflow = tail.len().saturating_sub(15);
    if overflow > 0 {
      tail.drain(0..overflow);
    }
  }

  fn stderr_text(&self) -> String {
    self.stderr_tail.lock().unwrap().join("\n")
  }
}

fn start_backend(app: &tauri::AppHandle) -> Result<Arc<StartupTrace>, String> {
  let resource_dir = app
    .path()
    .resource_dir()
    .map_err(|error| format!("无法定位资源目录：{error}"))?;
  // Tauri bundles place resources below `resource_dir()`, while a direct
  // `--no-bundle` build keeps the generated `resources` folder below it.
  let script_candidates = [
    resource_dir.join("server").join("server").join("index.js"),
    resource_dir.join("resources").join("server").join("server").join("index.js"),
  ];
  let script = script_candidates
    .iter()
    .find(|candidate| candidate.is_file())
    .cloned()
    .ok_or_else(|| format!("资源目录下未找到后端脚本：{}", resource_dir.display()))?;
  let data_dir = app
    .path()
    .app_data_dir()
    .map_err(|error| format!("无法定位数据目录：{error}"))?
    .join("data");
  std::fs::create_dir_all(&data_dir)
    .map_err(|error| format!("无法创建数据目录 {}：{error}", data_dir.display()))?;

  log::info!(
    "starting backend: script={}, data_dir={}",
    script.display(),
    data_dir.display()
  );

  // Node's Windows entrypoint resolver does not accept the extended `\\?\`
  // prefix that Tauri may return for bundled paths.
  let script_arg = script
    .to_string_lossy()
    .strip_prefix("\\\\?\\")
    .unwrap_or(&script.to_string_lossy())
    .to_string();
  let data_arg = data_dir.to_string_lossy().to_string();

  // 端口归属不能证明原窗口已经退出。只停止自己持有的子进程。
  match inspect_port() {
    PortOwner::Free => {}
    PortOwner::OurBackend(version) => return Err(format!("端口 {BACKEND_PORT} 上已有运行中的后端（{version}），请先关闭原窗口或稍后重试。")),
    PortOwner::SomeoneElse => {
      return Err(format!(
        "端口 {BACKEND_PORT} 被其他程序占用，后端服务无法启动。\n请结束占用该端口的程序后重试（命令行执行 netstat -ano | findstr {BACKEND_PORT} 可以查到占用它的进程号）。"
      ))
    }
  }

  let trace = Arc::new(StartupTrace::new());
  let events_trace = Arc::clone(&trace);
  let state = app.state::<BackendState>();
  let mut slot = state.child.lock().unwrap();
  if state.stopping.load(Ordering::Acquire) {
    return Err("应用正在退出".into());
  }
  let (mut events, child) = app
    .shell()
    .sidecar("node")
    .map_err(|error| format!("未找到打包的 node 可执行文件：{error}"))?
    .args([script_arg])
    .env("CHATCANVAS_MCP_ADMIN", app.state::<McpAdmin>().0.clone())
    .env("PORT", BACKEND_PORT.to_string())
    .env("DATA_DIR", data_arg)
    // 让后端看守桌面端进程，桌面端被强杀时后端跟着退出，不留占着端口的孤儿
    .env("EXIT_WITH_PARENT", "1")
    .current_dir(resource_dir.clone())
    .spawn()
    .map_err(|error| format!("启动 node 进程失败：{error}"))?;

  slot.replace(child);
  drop(slot);
  tauri::async_runtime::spawn(async move {
    while let Some(event) = events.recv().await {
      match event {
        CommandEvent::Stdout(output) => {
          log::info!("backend: {}", String::from_utf8_lossy(&output).trim());
        }
        CommandEvent::Stderr(output) => {
          let text = String::from_utf8_lossy(&output).trim().to_string();
          if !text.is_empty() {
            log::error!("backend: {text}");
            events_trace.record_stderr(text);
          }
        }
        CommandEvent::Error(message) => {
          log::error!("backend sidecar: {message}");
          events_trace.record_stderr(message);
        }
        CommandEvent::Terminated(payload) => {
          log::warn!("backend sidecar terminated with code {:?}", payload.code);
          events_trace.record_exit(payload.code.unwrap_or(-1));
        }
        _ => {}
      }
    }
  });

  let deadline = Instant::now() + Duration::from_millis(BACKEND_START_TIMEOUT_MS);
  // 等到端口上真的是本应用的后端在应答为止。只看 TCP 连得通是不够的：
  // 别的程序占着端口一样连得通，那样界面会连到不相干的服务上
  let mut answered_by_other = false;
  loop {
    if port_open(Duration::from_millis(300)) {
      if probe_health(Duration::from_millis(1500))
        .as_deref()
        .and_then(our_backend_version)
        .is_some()
      {
        return Ok(trace);
      }
      answered_by_other = true;
    }
    let exit_code = trace.exit_code();
    if exit_code != SIDECAR_NOT_EXITED {
      let stderr = trace.stderr_text();
      return Err(format!(
        "后端进程提前退出（退出码 {exit_code}）{}",
        if stderr.is_empty() {
          String::new()
        } else {
          format!("\n后端输出：\n{stderr}")
        }
      ));
    }
    if Instant::now() >= deadline {
      return Err(format!(
        "后端 {} 秒内未在端口 {BACKEND_PORT} 就绪{}",
        BACKEND_START_TIMEOUT_MS / 1000,
        if answered_by_other {
          "（端口有响应，但不是本应用的后端）"
        } else {
          ""
        }
      ));
    }
    thread::sleep(Duration::from_millis(100));
  }
}

fn supervise_backend(app: tauri::AppHandle, mut trace: Arc<StartupTrace>) {
  let state = app.state::<BackendState>();
  let mut attempts = 0;
  let mut ready_since = Instant::now();
  while !state.stopping.load(Ordering::Acquire) {
    if trace.exit_code() == SIDECAR_NOT_EXITED {
      thread::sleep(Duration::from_millis(500));
      continue;
    }
    if ready_since.elapsed() >= Duration::from_secs(300) {
      attempts = 0;
    }
    let _ = app.emit("backend-status", "recovering");
    loop {
      if state.stopping.load(Ordering::Acquire) { return; }
      if attempts >= 3 {
        let _ = app.emit("backend-status", "failed");
        return;
      }
      thread::sleep(Duration::from_secs(1 << attempts));
      attempts += 1;
      match start_backend(&app) {
        Ok(next) => {
          trace = next;
          ready_since = Instant::now();
          let _ = app.emit("backend-status", "ready");
          break;
        }
        Err(error) => {
          log::warn!("backend recovery attempt {attempts} failed: {error}");
          if let Some(child) = state.child.lock().unwrap().take() {
            let _ = child.kill();
          }
        }
      }
    }
  }
}

fn stop_backend(app: &tauri::AppHandle) {
  let state = app.state::<BackendState>();
  state.stopping.store(true, Ordering::Release);
  if let Some(child) = state.child.lock().unwrap().take() {
    let _ = child.kill();
  };
}

/// 安装更新前必须先让内置后端退出。
///
/// `resources/server/**` 和其中的 `node.exe` 正被后端子进程占着，而 NSIS 安装时
/// 父进程（桌面端）还活着——`EXIT_WITH_PARENT` 只在父进程死后才生效，等不到那一刻。
/// 所以这里显式结束 sidecar，并等到 17892 真的释放再让前端开始安装。
#[tauri::command]
fn prepare_for_update(app: tauri::AppHandle) -> Result<(), String> {
  log::info!("preparing for update: stopping backend");
  stop_backend(&app);
  let deadline = Instant::now() + Duration::from_secs(15);
  while Instant::now() < deadline {
    if !port_open(Duration::from_millis(200)) {
      log::info!("backend stopped, port {BACKEND_PORT} released");
      return Ok(());
    }
    thread::sleep(Duration::from_millis(150));
  }
  Err(format!(
    "内置后端仍占用端口 {BACKEND_PORT}，更新包无法安全覆盖文件。请先关闭应用，再手动安装新版本。"
  ))
}

/// 便携版的判定：可执行文件旁边有 `.portable` 标记。
///
/// 便携版不能走自动安装——NSIS 会装进 `%LOCALAPPDATA%`，用户原来的便携目录还在，
/// 同一台机器上会出现两个版本、却共用同一份数据目录，比不更新更难排查。
#[tauri::command]
fn is_portable_build() -> bool {
  std::env::current_exe()
    .ok()
    .and_then(|exe| exe.parent().map(|dir| dir.join(".portable").exists()))
    .unwrap_or(false)
}

fn report_startup_failure(app: &tauri::AppHandle, error: String) {
  log::error!("backend startup failed: {error}");
  let handle = app.clone();
  thread::spawn(move || {
    let product = handle.config().product_name.as_deref().unwrap_or(&handle.package_info().name);
    let identifier = &handle.config().identifier;
    let mac_app = format!("/Applications/{product}.app");
    let mac_app = if mac_app.contains(' ') { format!("\"{mac_app}\"") } else { mac_app };
    handle
      .dialog()
      .message(format!(
        "后端服务启动失败，应用即将退出。\n\n原因：{error}\n\n排查建议：\n1. macOS：若正从安装镜像（DMG）直接运行，请先把应用拖入「应用程序」文件夹再打开；并在「终端」执行 xattr -cr {mac_app} 后重试\n2. 查看详细日志：macOS 在 ~/Library/Logs/{identifier}/，Windows 在 %LOCALAPPDATA%\\{identifier}\\logs\\"
      ))
      .kind(MessageDialogKind::Error)
      .title(format!("{product} 启动失败"))
      .blocking_show();
    handle.exit(1);
  });
}

struct McpAdmin(String);

#[tauri::command]
fn mcp_admin(window: tauri::WebviewWindow, state: tauri::State<'_, McpAdmin>) -> Result<String, String> {
  if window.label() != "main" {
    return Err("仅主窗口可管理本地 MCP".into());
  }
  if state.0.is_empty() {
    return Err("请通过 npm run tauri:dev 重新启动桌面开发版".into());
  }
  Ok(state.0.clone())
}

fn install_mcp_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
  use tauri::menu::{Menu, MenuItem};
  use tauri::tray::TrayIconBuilder;
  if app.tray_by_id("mcp").is_some() { return Ok(()); }
  let show = MenuItem::with_id(app, "mcp-show", "显示主窗口", true, None::<&str>)?;
  let quit = MenuItem::with_id(app, "mcp-quit", "退出并停止本地服务", true, None::<&str>)?;
  let menu = Menu::with_items(app, &[&show, &quit])?;
  let mut tray = TrayIconBuilder::with_id("mcp").menu(&menu)
    .tooltip(app.config().product_name.as_deref().unwrap_or("MCP"))
    .on_menu_event(|app, event| match event.id.as_ref() {
      "mcp-show" => if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
      },
      "mcp-quit" => app.exit(0),
      _ => {}
    });
  if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
  tray.build(app)?;
  Ok(())
}

pub fn run_app() {
  tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|app, _, _| {
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
      }
    }))
    .plugin(
      tauri_plugin_log::Builder::default()
        .level(log::LevelFilter::Info)
        .build(),
    )
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_shell::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .invoke_handler(tauri::generate_handler![
      mcp_admin,
      prepare_for_update,
      is_portable_build
    ])
    .manage(McpAdmin(if cfg!(debug_assertions) {
      std::env::var("CHATCANVAS_MCP_ADMIN").unwrap_or_default()
    } else {
      uuid::Uuid::new_v4().to_string()
    }))
    .on_window_event(|window, event| {
      if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == "main" && !cfg!(debug_assertions)
          && window.app_handle().path().app_data_dir().is_ok_and(|dir| dir.join("data/mcp-background").is_file())
          && install_mcp_tray(window.app_handle()).is_ok() && window.hide().is_ok() {
          api.prevent_close();
        }
      }
    })
    .manage(BackendState::default())
    .setup(|app| {
      if !cfg!(debug_assertions) {
        let handle = app.handle().clone();
        match start_backend(&handle) {
          Ok(trace) => { thread::spawn(move || supervise_backend(handle, trace)); }
          Err(error) => report_startup_failure(&handle, error),
        }
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if matches!(event, RunEvent::Exit) {
        stop_backend(app);
      }
    });
}
