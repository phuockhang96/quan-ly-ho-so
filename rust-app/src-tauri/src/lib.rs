mod db;
mod model;
mod spreadsheet;

use std::{collections::HashMap, fs, path::Path, sync::Mutex};

#[cfg(target_os = "windows")]
use std::io;

use model::{
    AddSubjectInput, FillLookupInput, LookupModule, LookupRecord, LookupStats, SaveResultInput,
};
use rusqlite::Connection;
use tauri::{
    webview::{Webview, WebviewBuilder},
    LogicalPosition, LogicalSize, Manager, Wry,
};

struct AppState {
    conn: Mutex<Connection>,
    site_views: Mutex<HashMap<String, Webview<Wry>>>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ViewBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl ViewBounds {
    fn validate(&self) -> Result<(), String> {
        if !self.x.is_finite()
            || !self.y.is_finite()
            || !self.width.is_finite()
            || !self.height.is_finite()
            || self.x < 0.0
            || self.y < 0.0
            || self.width < 180.0
            || self.height < 140.0
            || self.width > 10_000.0
            || self.height > 10_000.0
        {
            return Err("Kích thước vùng webview không hợp lệ.".to_string());
        }
        Ok(())
    }
}

const SITES: [(&str, &str, [u8; 16]); 5] = [
    ("zalo", "https://chat.zalo.me/", *b"wellcom.zalo.001"),
    (
        "gdt",
        "https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp",
        *b"wellcom.gdt.0001",
    ),
    ("mst", "https://masothue.com/", *b"wellcom.mst.0001"),
    (
        "bhyt",
        "https://baohiemxahoi.gov.vn/tracuu/Pages/tra-cuu-thoi-han-su-dung-the-bhyt.aspx",
        *b"wellcom.bhyt.001",
    ),
    (
        "facebook",
        "https://www.facebook.com/",
        *b"wellcom.fb.00001",
    ),
];
const ZCHAT_EXTENSION_ID: &str = "kgbfpnnjchndjegeckjggbgcmklefman";

fn app_error(message: String) -> std::io::Error {
    std::io::Error::other(message)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir)?;
            let database_path = data_dir.join("wellcom-lookup.sqlite3");
            let conn = db::initialize(&database_path).map_err(app_error)?;

            #[cfg(target_os = "windows")]
            let zalo_extension_dir = prepare_zalo_extension(app)?;

            let window = tauri::window::WindowBuilder::new(app, "main")
                .title("WELLCOM Lookup")
                .inner_size(1320.0, 860.0)
                .min_inner_size(1050.0, 680.0)
                .build()?;

            let core_builder =
                WebviewBuilder::new("core", tauri::WebviewUrl::App("index.html".into()))
                    .auto_resize()
                    .focused(true)
                    .on_navigation(|url| {
                        url.scheme() == "tauri"
                            || (url.scheme() == "http"
                                && url.host_str() == Some("tauri.localhost"))
                            || (cfg!(debug_assertions)
                                && matches!(url.host_str(), Some("localhost" | "127.0.0.1")))
                    });
            let window_size = window.inner_size()?;
            window.add_child(core_builder, LogicalPosition::new(0.0, 0.0), window_size)?;

            let mut site_views = HashMap::new();
            for (label, _, profile_id) in SITES {
                let is_zalo = label == "zalo";
                let builder = WebviewBuilder::new(
                    label,
                    tauri::WebviewUrl::External("about:blank".parse().expect("valid blank URL")),
                )
                .profile_identifier(profile_id)
                .on_navigation(move |url| {
                    url.scheme() == "https"
                        || url.scheme() == "about"
                        || (is_zalo
                            && url.scheme() == "chrome-extension"
                            && url.host_str() == Some(ZCHAT_EXTENSION_ID))
                });
                #[cfg(target_os = "windows")]
                let builder = if label == "zalo" {
                    builder
                        .browser_extensions_enabled(true)
                        .extensions_path(&zalo_extension_dir)
                } else {
                    builder
                };
                let view = window.add_child(
                    builder,
                    LogicalPosition::new(0.0, 0.0),
                    LogicalSize::new(1.0, 1.0),
                )?;
                view.hide()?;
                site_views.insert(label.to_string(), view);
            }

            app.manage(AppState {
                conn: Mutex::new(conn),
                site_views: Mutex::new(site_views),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_records,
            get_stats,
            get_history,
            add_subject,
            save_result,
            set_retry,
            import_xlsx,
            export_xlsx,
            import_legacy_database,
            open_site,
            hide_sites,
            resize_site,
            reload_site,
            zalo_extension_available,
            open_zalo_tool,
            fill_lookup_form
        ])
        .run(tauri::generate_context!())
        .expect("lỗi khi chạy WELLCOM Lookup");
}

#[tauri::command]
fn list_records(
    state: tauri::State<'_, AppState>,
    module: LookupModule,
) -> Result<Vec<LookupRecord>, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::list_records(&conn, module)
}

#[tauri::command]
fn get_stats(
    state: tauri::State<'_, AppState>,
    module: LookupModule,
) -> Result<LookupStats, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::stats(&conn, module)
}

#[tauri::command]
fn get_history(
    state: tauri::State<'_, AppState>,
    record_id: i64,
) -> Result<Vec<model::LookupHistory>, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::history(&conn, record_id)
}

#[tauri::command]
fn add_subject(state: tauri::State<'_, AppState>, input: AddSubjectInput) -> Result<bool, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::add_subject(
        &conn,
        input.module,
        &input.subject_key,
        input.subject_name.as_deref(),
        input.birth_date.as_deref(),
    )
}

#[tauri::command]
fn save_result(state: tauri::State<'_, AppState>, input: SaveResultInput) -> Result<(), String> {
    if input.result_primary.trim().is_empty() {
        return Err("Hãy nhập kết quả trước khi lưu.".to_string());
    }
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::save_result(
        &mut conn,
        input.module,
        input.record_id,
        &input.result_primary,
        input.result_secondary.as_deref(),
        input.extra_info.as_deref(),
    )
}

#[tauri::command]
fn set_retry(
    state: tauri::State<'_, AppState>,
    module: LookupModule,
    record_id: i64,
) -> Result<(), String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::set_retry(&conn, module, record_id)
}

#[tauri::command]
fn import_xlsx(
    state: tauri::State<'_, AppState>,
    module: LookupModule,
    path: String,
) -> Result<model::ImportSummary, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    spreadsheet::import_xlsx(&conn, module, Path::new(&path))
}

#[tauri::command]
fn export_xlsx(
    state: tauri::State<'_, AppState>,
    module: LookupModule,
    path: String,
) -> Result<usize, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    spreadsheet::export_xlsx(&conn, module, Path::new(&path))
}

#[tauri::command]
fn import_legacy_database(
    state: tauri::State<'_, AppState>,
    module: LookupModule,
    path: String,
) -> Result<usize, String> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| "Database đang bận.".to_string())?;
    db::import_legacy_database(&mut conn, module, Path::new(&path))
}

#[tauri::command]
fn open_site(
    state: tauri::State<'_, AppState>,
    site_id: String,
    bounds: ViewBounds,
) -> Result<String, String> {
    bounds.validate()?;
    let (_, target, _) = SITES
        .iter()
        .find(|(label, _, _)| *label == site_id)
        .ok_or_else(|| "Tab webview không hợp lệ.".to_string())?;
    let views = state
        .site_views
        .lock()
        .map_err(|_| "Webview đang bận.".to_string())?;
    for view in views.values() {
        view.hide().map_err(|error| error.to_string())?;
    }
    let view = views
        .get(&site_id)
        .ok_or_else(|| "Không tìm thấy webview.".to_string())?;
    view.set_position(LogicalPosition::new(bounds.x, bounds.y))
        .map_err(|error| error.to_string())?;
    view.set_size(LogicalSize::new(bounds.width, bounds.height))
        .map_err(|error| error.to_string())?;
    if view.url().map_err(|error| error.to_string())?.as_str() == "about:blank" {
        view.navigate(
            target
                .parse()
                .map_err(|error: url::ParseError| error.to_string())?,
        )
        .map_err(|error| error.to_string())?;
    }
    view.show().map_err(|error| error.to_string())?;
    view.set_focus().map_err(|error| error.to_string())?;
    Ok(target.to_string())
}

#[tauri::command]
fn hide_sites(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let views = state
        .site_views
        .lock()
        .map_err(|_| "Webview đang bận.".to_string())?;
    for view in views.values() {
        view.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn resize_site(
    state: tauri::State<'_, AppState>,
    site_id: String,
    bounds: ViewBounds,
) -> Result<(), String> {
    bounds.validate()?;
    let views = state
        .site_views
        .lock()
        .map_err(|_| "Webview đang bận.".to_string())?;
    let view = views
        .get(&site_id)
        .ok_or_else(|| "Tab webview không hợp lệ.".to_string())?;
    view.set_position(LogicalPosition::new(bounds.x, bounds.y))
        .map_err(|error| error.to_string())?;
    view.set_size(LogicalSize::new(bounds.width, bounds.height))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn reload_site(state: tauri::State<'_, AppState>, site_id: String) -> Result<(), String> {
    let views = state
        .site_views
        .lock()
        .map_err(|_| "Webview đang bận.".to_string())?;
    views
        .get(&site_id)
        .ok_or_else(|| "Tab webview không hợp lệ.".to_string())?
        .reload()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn fill_lookup_form(
    state: tauri::State<'_, AppState>,
    input: FillLookupInput,
) -> Result<(), String> {
    let view_id = input.module.as_str();
    let views = state
        .site_views
        .lock()
        .map_err(|_| "Webview đang bận.".to_string())?;
    let view = views
        .get(view_id)
        .ok_or_else(|| "Không tìm thấy trang tra cứu.".to_string())?;
    let key = serde_json::to_string(&input.subject_key).map_err(|error| error.to_string())?;
    let name = serde_json::to_string(&input.subject_name.unwrap_or_default())
        .map_err(|error| error.to_string())?;
    let birth_date = serde_json::to_string(&input.birth_date.unwrap_or_default())
        .map_err(|error| error.to_string())?;
    let script = match input.module {
        LookupModule::Gdt => format!(
            "(() => {{ const e=document.querySelector('input[name=\\\"mst\\\"]'); if(e){{e.value={key};e.dispatchEvent(new Event('input',{{bubbles:true}}));e.dispatchEvent(new Event('change',{{bubbles:true}}));}} }})()"
        ),
        LookupModule::Mst => format!(
            "(() => {{ const e=document.querySelector('#search'); if(e){{e.value={key};e.dispatchEvent(new Event('input',{{bubbles:true}}));e.dispatchEvent(new Event('change',{{bubbles:true}}));e.focus();}} }})()"
        ),
        LookupModule::Bhyt => format!(
            "(() => {{ const set=(s,v)=>{{const e=document.querySelector(s);if(e){{e.value=v;e.dispatchEvent(new Event('input',{{bubbles:true}}));e.dispatchEvent(new Event('change',{{bubbles:true}}));}}}};set('#txtHoTen',{name});set('#txtNgaySinh',{birth_date});set('#txtMaThe',{key}); }})()"
        ),
    };
    view.eval(script).map_err(|error| error.to_string())
}

#[tauri::command]
fn zalo_extension_available() -> bool {
    cfg!(target_os = "windows")
}

#[tauri::command]
fn open_zalo_tool(state: tauri::State<'_, AppState>, tool: String) -> Result<(), String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (state, tool);
        return Err("Công cụ ZChat extension hiện chỉ có trong bản Windows.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        let page = match tool.as_str() {
            "dashboard" => "page/popup.html",
            "settings" => "page/options.html",
            "analytics" => "page/analytics_dashboard.html",
            _ => return Err("Công cụ ZChat không hợp lệ.".to_string()),
        };
        let views = state
            .site_views
            .lock()
            .map_err(|_| "Webview đang bận.".to_string())?;
        let view = views
            .get("zalo")
            .ok_or_else(|| "Không tìm thấy tab Zalo.".to_string())?;
        let target = format!("chrome-extension://{ZCHAT_EXTENSION_ID}/{page}");
        view.navigate(
            target
                .parse()
                .map_err(|error: url::ParseError| error.to_string())?,
        )
        .map_err(|error| error.to_string())?;
        view.set_focus().map_err(|error| error.to_string())
    }
}

#[cfg(target_os = "windows")]
fn prepare_zalo_extension(
    app: &tauri::App,
) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    let resource = app.path().resource_dir()?.join("zchat-extension.zip");
    let extension_dir = app.path().app_data_dir()?.join("extensions/zchat-17.7.66");
    if extension_dir.join("manifest.json").is_file() {
        return Ok(extension_dir);
    }

    let archive_file = fs::File::open(&resource).map_err(|error| {
        io::Error::new(
            error.kind(),
            format!(
                "Không tìm thấy gói ZChat extension: {} ({error})",
                resource.display()
            ),
        )
    })?;
    let mut archive = zip::ZipArchive::new(archive_file)?;
    fs::create_dir_all(&extension_dir)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        let relative = entry.enclosed_name().ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                "Đường dẫn extension không hợp lệ.",
            )
        })?;
        let destination = extension_dir.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&destination)?;
        } else {
            if let Some(parent) = destination.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut output = fs::File::create(destination)?;
            io::copy(&mut entry, &mut output)?;
        }
    }
    if !extension_dir.join("manifest.json").is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Gói ZChat không có manifest.json.",
        )
        .into());
    }
    Ok(extension_dir)
}
