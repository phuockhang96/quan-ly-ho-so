use std::{fs, path::Path};

use calamine::{open_workbook_auto, Data, Reader};
use rusqlite::Connection;
use rust_xlsxwriter::Workbook;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

use crate::{
    db,
    model::{ImportSummary, LookupModule, LookupRecord},
};

pub fn import_xlsx(
    conn: &Connection,
    module: LookupModule,
    path: &Path,
) -> Result<ImportSummary, String> {
    let mut header = [0_u8; 8];
    let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
    use std::io::Read;
    let _ = file.read(&mut header).map_err(|error| error.to_string())?;
    if header.starts_with(b"SCDSA") {
        return Err(
            "Tệp đang được bảo vệ SCDSA. Hãy xuất XLSX bằng quy trình được cấp quyền rồi nhập lại."
                .to_string(),
        );
    }

    let mut workbook =
        open_workbook_auto(path).map_err(|error| format!("Không đọc được XLSX: {error}"))?;
    let range = workbook
        .worksheet_range_at(0)
        .ok_or_else(|| "Workbook không có sheet dữ liệu.".to_string())?
        .map_err(|error| format!("Không đọc được sheet: {error}"))?;
    let mut rows = range.rows();
    let header_row = rows
        .next()
        .ok_or_else(|| "Workbook không có dòng tiêu đề.".to_string())?;
    let headers: Vec<String> = header_row.iter().map(cell_text).collect();
    let columns = resolve_columns(module, &headers)?;

    let mut summary = ImportSummary {
        total_rows: 0,
        added: 0,
        updated: 0,
        skipped: 0,
    };
    for row in rows {
        let get = |index: Option<usize>| -> Option<String> {
            index
                .and_then(|index| row.get(index))
                .map(cell_text)
                .filter(|value| !value.trim().is_empty())
        };
        let Some(key) = get(Some(columns.key)) else {
            continue;
        };
        summary.total_rows += 1;
        let result_primary = get(columns.result_primary);
        let status = get(columns.status);
        let status = status
            .as_deref()
            .map(normalize_status)
            .or_else(|| result_primary.as_ref().map(|_| "done".to_string()));
        let was_added = db::insert_imported(
            conn,
            module,
            &key,
            get(columns.name).as_deref(),
            get(columns.birth_date).as_deref(),
            result_primary.as_deref(),
            get(columns.result_secondary).as_deref(),
            get(columns.extra_info).as_deref(),
            status.as_deref(),
            get(columns.fetched_at).as_deref(),
        )?;
        if was_added {
            summary.added += 1;
        } else if result_primary.is_some()
            || get(columns.name).is_some()
            || get(columns.birth_date).is_some()
        {
            summary.updated += 1;
        } else {
            summary.skipped += 1;
        }
    }
    Ok(summary)
}

pub fn export_xlsx(conn: &Connection, module: LookupModule, path: &Path) -> Result<usize, String> {
    let records = db::list_records(conn, module)?;
    let mut workbook = Workbook::new();
    let worksheet = workbook.add_worksheet();
    let (sheet_name, headers): (&str, &[&str]) = match module {
        LookupModule::Gdt => (
            "Ket Qua GDT",
            &[
                "MST Đầu Vào",
                "Tên Khách Hàng",
                "MST Đầu Ra",
                "Thông Tin Phụ",
                "Trạng Thái",
                "Ngày Lấy KQ",
            ],
        ),
        LookupModule::Mst => (
            "Kết Quả MST",
            &["Mã Khách Hàng", "Kết Quả", "Ngày Lấy KQ", "Trạng Thái"],
        ),
        LookupModule::Bhyt => (
            "Kết Quả BHYT",
            &[
                "Mã thẻ",
                "Họ Tên",
                "Ngày Sinh",
                "Kết Quả lần 1",
                "Kết Quả lần 2",
                "Ngày Lấy KQ",
                "Trạng Thái",
            ],
        ),
    };
    worksheet
        .set_name(sheet_name)
        .map_err(|error| error.to_string())?;
    for (column, title) in headers.iter().enumerate() {
        worksheet
            .write_string(0, column as u16, *title)
            .map_err(|error| error.to_string())?;
        worksheet
            .set_column_width(column as u16, 24.0)
            .map_err(|error| error.to_string())?;
    }
    for (index, record) in records.iter().enumerate() {
        let row = (index + 1) as u32;
        let values = export_values(module, record);
        for (column, value) in values.iter().enumerate() {
            worksheet
                .write_string(row, column as u16, value)
                .map_err(|error| error.to_string())?;
        }
    }
    workbook
        .save(path)
        .map_err(|error| format!("Không ghi được file XLSX: {error}"))?;
    Ok(records.len())
}

struct ColumnMap {
    key: usize,
    name: Option<usize>,
    birth_date: Option<usize>,
    result_primary: Option<usize>,
    result_secondary: Option<usize>,
    extra_info: Option<usize>,
    status: Option<usize>,
    fetched_at: Option<usize>,
}

fn resolve_columns(module: LookupModule, headers: &[String]) -> Result<ColumnMap, String> {
    let normalized: Vec<String> = headers.iter().map(|header| normalize(header)).collect();
    let find = |aliases: &[&str]| -> Option<usize> {
        normalized.iter().position(|header| {
            aliases
                .iter()
                .any(|alias| header == alias || header.contains(alias))
        })
    };
    let key = match module {
        LookupModule::Gdt => find(&["mst dau vao", "mst", "ma so thue"]),
        LookupModule::Mst => find(&["ma khach hang", "cccd", "id", "ma dinh danh"]),
        LookupModule::Bhyt => find(&["ma the", "mathe", "id", "so the bhyt"]),
    }
    .ok_or_else(|| match module {
        LookupModule::Gdt => "Không tìm thấy cột MST trong file.".to_string(),
        LookupModule::Mst => "Không tìm thấy cột ID/CCCD trong file.".to_string(),
        LookupModule::Bhyt => "Không tìm thấy cột mã thẻ/ID trong file.".to_string(),
    })?;
    let (name, birth_date, result_primary, result_secondary, extra_info) = match module {
        LookupModule::Gdt => (
            find(&["ten khach hang", "ten nguoi nop thue", "ho ten", "name"]),
            None,
            find(&["cccd tim duoc", "mst dau ra", "ket qua", "cccd"]),
            None,
            find(&["thong tin phu", "extra info"]),
        ),
        LookupModule::Mst => (
            None,
            None,
            find(&["ket qua", "ma so thue", "tax id"]),
            None,
            None,
        ),
        LookupModule::Bhyt => (
            find(&["ho ten", "name"]),
            find(&["ngay sinh", "dob", "birth date"]),
            find(&["ket qua lan 1", "ket qua", "result"]),
            find(&["ket qua lan 2", "ketqua 2"]),
            None,
        ),
    };
    Ok(ColumnMap {
        key,
        name,
        birth_date,
        result_primary,
        result_secondary,
        extra_info,
        status: find(&["trang thai", "status"]),
        fetched_at: find(&["ngay lay kq", "ngay lay ket qua", "fetch date"]),
    })
}

fn export_values(module: LookupModule, record: &LookupRecord) -> Vec<String> {
    let value = |option: &Option<String>| option.clone().unwrap_or_default();
    match module {
        LookupModule::Gdt => vec![
            record.subject_key.clone(),
            value(&record.subject_name),
            value(&record.result_primary),
            value(&record.extra_info),
            record.status.clone(),
            value(&record.fetched_at),
        ],
        LookupModule::Mst => vec![
            record.subject_key.clone(),
            value(&record.result_primary),
            value(&record.fetched_at),
            record.status.clone(),
        ],
        LookupModule::Bhyt => vec![
            record.subject_key.clone(),
            value(&record.subject_name),
            value(&record.birth_date),
            value(&record.result_primary),
            value(&record.result_secondary),
            value(&record.fetched_at),
            record.status.clone(),
        ],
    }
}

fn normalize(value: &str) -> String {
    value
        .nfd()
        .filter(|character| !is_combining_mark(*character))
        .collect::<String>()
        .to_lowercase()
        .replace('đ', "d")
        .replace(['_', '-'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn normalize_status(value: &str) -> String {
    let value = normalize(value);
    if value.contains("retry") || value.contains("loi") || value.contains("that bai") {
        "retry".to_string()
    } else if value.contains("done")
        || value.contains("hoan thanh")
        || value.contains("thanh cong")
        || value.contains("success")
    {
        "done".to_string()
    } else {
        "wait".to_string()
    }
}

fn cell_text(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::Float(value) if value.fract() == 0.0 => format!("{value:.0}"),
        Data::Float(value) => value.to_string(),
        _ => cell.to_string().trim().to_string(),
    }
}
