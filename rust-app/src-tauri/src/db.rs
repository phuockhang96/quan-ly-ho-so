use std::path::Path;

use chrono::Local;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};

use crate::model::{LookupHistory, LookupModule, LookupRecord, LookupStats};

pub fn initialize(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|error| error.to_string())?;
    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(|error| error.to_string())?;
    conn.pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS lookup_records (
            id INTEGER PRIMARY KEY,
            module TEXT NOT NULL CHECK (module IN ('gdt', 'mst', 'bhyt')),
            subject_key TEXT NOT NULL,
            subject_name TEXT,
            birth_date TEXT,
            result_primary TEXT,
            result_secondary TEXT,
            extra_info TEXT,
            status TEXT NOT NULL DEFAULT 'wait',
            fetched_at TEXT,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(module, subject_key)
        );
        CREATE INDEX IF NOT EXISTS idx_lookup_records_module_status
            ON lookup_records(module, status);
        CREATE TABLE IF NOT EXISTS lookup_history (
            id INTEGER PRIMARY KEY,
            record_id INTEGER NOT NULL REFERENCES lookup_records(id) ON DELETE CASCADE,
            attempt_no INTEGER NOT NULL,
            result_primary TEXT,
            result_secondary TEXT,
            extra_info TEXT,
            fetched_at TEXT NOT NULL,
            UNIQUE(record_id, attempt_no)
        );",
    )
    .map_err(|error| error.to_string())?;
    Ok(conn)
}

pub fn list_records(conn: &Connection, module: LookupModule) -> Result<Vec<LookupRecord>, String> {
    let mut statement = conn
        .prepare(
            "SELECT id, module, subject_key, subject_name, birth_date, result_primary,
                    result_secondary, extra_info, status, fetched_at
             FROM lookup_records WHERE module = ?1 ORDER BY id DESC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([module.as_str()], |row| {
            Ok(LookupRecord {
                id: row.get(0)?,
                module: row.get(1)?,
                subject_key: row.get(2)?,
                subject_name: row.get(3)?,
                birth_date: row.get(4)?,
                result_primary: row.get(5)?,
                result_secondary: row.get(6)?,
                extra_info: row.get(7)?,
                status: row.get(8)?,
                fetched_at: row.get(9)?,
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

pub fn stats(conn: &Connection, module: LookupModule) -> Result<LookupStats, String> {
    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM lookup_records WHERE module = ?1",
            [module.as_str()],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let pending: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM lookup_records WHERE module = ?1 AND status = 'wait'",
            [module.as_str()],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let retry: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM lookup_records WHERE module = ?1 AND status = 'retry'",
            [module.as_str()],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let done: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM lookup_records WHERE module = ?1 AND status = 'done'",
            [module.as_str()],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    Ok(LookupStats {
        total,
        pending,
        retry,
        done,
    })
}

pub fn history(conn: &Connection, record_id: i64) -> Result<Vec<LookupHistory>, String> {
    let mut statement = conn
        .prepare(
            "SELECT attempt_no, result_primary, result_secondary, extra_info, fetched_at
             FROM lookup_history WHERE record_id = ?1 ORDER BY attempt_no DESC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([record_id], |row| {
            Ok(LookupHistory {
                attempt_no: row.get(0)?,
                result_primary: row.get(1)?,
                result_secondary: row.get(2)?,
                extra_info: row.get(3)?,
                fetched_at: row.get(4)?,
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

pub fn save_result(
    conn: &mut Connection,
    module: LookupModule,
    record_id: i64,
    result_primary: &str,
    result_secondary: Option<&str>,
    extra_info: Option<&str>,
) -> Result<(), String> {
    let fetched_at = Local::now().format("%d/%m/%Y %H:%M:%S").to_string();
    let transaction = conn.transaction().map_err(|error| error.to_string())?;
    let exists: Option<i64> = transaction
        .query_row(
            "SELECT id FROM lookup_records WHERE id = ?1 AND module = ?2",
            params![record_id, module.as_str()],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if exists.is_none() {
        return Err("Không tìm thấy hồ sơ đã chọn.".to_string());
    }
    transaction
        .execute(
            "UPDATE lookup_records
             SET result_primary = ?1, result_secondary = ?2, extra_info = ?3,
                 status = 'done', fetched_at = ?4, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?5 AND module = ?6",
            params![
                result_primary.trim(),
                result_secondary,
                extra_info,
                fetched_at,
                record_id,
                module.as_str()
            ],
        )
        .map_err(|error| error.to_string())?;
    transaction
        .execute(
            "INSERT INTO lookup_history
                (record_id, attempt_no, result_primary, result_secondary, extra_info, fetched_at)
             SELECT ?1, COALESCE(MAX(attempt_no), 0) + 1, ?2, ?3, ?4, ?5
             FROM lookup_history WHERE record_id = ?1",
            params![
                record_id,
                result_primary.trim(),
                result_secondary,
                extra_info,
                fetched_at
            ],
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())
}

pub fn set_retry(conn: &Connection, module: LookupModule, record_id: i64) -> Result<(), String> {
    let changed = conn
        .execute(
            "UPDATE lookup_records SET status = 'retry', updated_at = CURRENT_TIMESTAMP
             WHERE id = ?1 AND module = ?2",
            params![record_id, module.as_str()],
        )
        .map_err(|error| error.to_string())?;
    if changed == 0 {
        return Err("Không tìm thấy hồ sơ đã chọn.".to_string());
    }
    Ok(())
}

pub fn add_subject(
    conn: &Connection,
    module: LookupModule,
    key: &str,
    name: Option<&str>,
    birth_date: Option<&str>,
) -> Result<bool, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Mã tra cứu không được để trống.".to_string());
    }
    let inserted = conn
        .execute(
            "INSERT INTO lookup_records (module, subject_key, subject_name, birth_date)
             VALUES (?1, ?2, ?3, ?4) ON CONFLICT(module, subject_key) DO NOTHING",
            params![
                module.as_str(),
                key,
                name.map(str::trim).filter(|value| !value.is_empty()),
                birth_date.map(str::trim).filter(|value| !value.is_empty())
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(inserted > 0)
}

pub fn insert_imported(
    conn: &Connection,
    module: LookupModule,
    key: &str,
    name: Option<&str>,
    birth_date: Option<&str>,
    result_primary: Option<&str>,
    result_secondary: Option<&str>,
    extra_info: Option<&str>,
    status: Option<&str>,
    fetched_at: Option<&str>,
) -> Result<bool, String> {
    let key = key.trim();
    if key.is_empty() {
        return Ok(false);
    }
    let exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM lookup_records WHERE module = ?1 AND subject_key = ?2)",
            params![module.as_str(), key],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let clean_result = result_primary
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let mapped_status = status
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("wait");
    conn.execute(
        "INSERT INTO lookup_records
            (module, subject_key, subject_name, birth_date, result_primary,
             result_secondary, extra_info, status, fetched_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, CURRENT_TIMESTAMP)
         ON CONFLICT(module, subject_key) DO UPDATE SET
            subject_name = COALESCE(NULLIF(excluded.subject_name, ''), lookup_records.subject_name),
            birth_date = COALESCE(NULLIF(excluded.birth_date, ''), lookup_records.birth_date),
            result_primary = CASE
                WHEN lookup_records.result_primary IS NULL OR trim(lookup_records.result_primary) = ''
                     OR upper(lookup_records.result_primary) LIKE '%ERROR%'
                     OR upper(lookup_records.result_primary) LIKE '%TIMEOUT%'
                THEN COALESCE(NULLIF(excluded.result_primary, ''), lookup_records.result_primary)
                ELSE lookup_records.result_primary END,
            result_secondary = COALESCE(NULLIF(excluded.result_secondary, ''), lookup_records.result_secondary),
            extra_info = COALESCE(NULLIF(excluded.extra_info, ''), lookup_records.extra_info),
            fetched_at = COALESCE(NULLIF(excluded.fetched_at, ''), lookup_records.fetched_at),
            status = CASE
                WHEN lookup_records.result_primary IS NULL OR trim(lookup_records.result_primary) = ''
                     OR upper(lookup_records.result_primary) LIKE '%ERROR%'
                     OR upper(lookup_records.result_primary) LIKE '%TIMEOUT%'
                THEN excluded.status ELSE lookup_records.status END,
            updated_at = CURRENT_TIMESTAMP",
        params![
            module.as_str(), key, name, birth_date, clean_result, result_secondary, extra_info,
            mapped_status, fetched_at
        ],
    )
    .map_err(|error| error.to_string())?;
    Ok(!exists)
}

pub fn import_legacy_database(
    conn: &mut Connection,
    module: LookupModule,
    path: &Path,
) -> Result<usize, String> {
    let source = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("Không mở được database cũ: {error}"))?;
    let table = match module {
        LookupModule::Gdt => "gdt_records",
        LookupModule::Mst => "mst_records",
        LookupModule::Bhyt => "bhyt_records",
    };
    let table_exists: bool = source
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
            [table],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !table_exists {
        return Err(format!("Database không có bảng {table}."));
    }
    let rows = match module {
        LookupModule::Gdt => {
            let mut stmt = source.prepare(
                "SELECT input_mst, name, output_mst, extra_info, status, fetch_date FROM gdt_records",
            ).map_err(|error| error.to_string())?;
            let mapped = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        None,
                        row.get::<_, Option<String>>(2)?,
                        None,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, Option<String>>(5)?,
                    ))
                })
                .map_err(|error| error.to_string())?;
            mapped
                .collect::<Result<Vec<_>, _>>()
                .map_err(|error| error.to_string())?
        }
        LookupModule::Mst => {
            let mut stmt = source.prepare(
                "SELECT id, NULL, NULL, ket_qua, NULL, NULL, status, fetch_date FROM mst_records",
            ).map_err(|error| error.to_string())?;
            let mapped = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, Option<String>>(2)?,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, Option<String>>(5)?,
                        row.get::<_, Option<String>>(6)?,
                        row.get::<_, Option<String>>(7)?,
                    ))
                })
                .map_err(|error| error.to_string())?;
            mapped
                .collect::<Result<Vec<_>, _>>()
                .map_err(|error| error.to_string())?
        }
        LookupModule::Bhyt => {
            let mut columns = Vec::new();
            let mut stmt = source
                .prepare("PRAGMA table_info(bhyt_records)")
                .map_err(|error| error.to_string())?;
            for column in stmt
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|error| error.to_string())?
            {
                columns.push(column.map_err(|error| error.to_string())?);
            }
            let second = if columns.iter().any(|column| column == "ketqua_2") {
                "ketqua_2"
            } else if columns.iter().any(|column| column == "ket_qua_2") {
                "ket_qua_2"
            } else {
                "NULL"
            };
            let query = format!(
                "SELECT ma_the, ho_ten, ngay_sinh, ket_qua_1, {second}, NULL, status, fetch_date FROM bhyt_records"
            );
            let mut stmt = source.prepare(&query).map_err(|error| error.to_string())?;
            let mapped = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, Option<String>>(2)?,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, Option<String>>(4)?,
                        row.get::<_, Option<String>>(5)?,
                        row.get::<_, Option<String>>(6)?,
                        row.get::<_, Option<String>>(7)?,
                    ))
                })
                .map_err(|error| error.to_string())?;
            mapped
                .collect::<Result<Vec<_>, _>>()
                .map_err(|error| error.to_string())?
        }
    };

    let transaction = conn.transaction().map_err(|error| error.to_string())?;
    let mut imported = 0;
    for (key, name, birth_date, result_primary, result_secondary, extra_info, status, fetched_at) in
        rows
    {
        let exists: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM lookup_records WHERE module=?1 AND subject_key=?2)",
                params![module.as_str(), key],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        transaction.execute(
            "INSERT INTO lookup_records
                (module, subject_key, subject_name, birth_date, result_primary,
                 result_secondary, extra_info, status, fetched_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(module, subject_key) DO UPDATE SET
                subject_name=COALESCE(excluded.subject_name, lookup_records.subject_name),
                birth_date=COALESCE(excluded.birth_date, lookup_records.birth_date),
                result_primary=COALESCE(excluded.result_primary, lookup_records.result_primary),
                result_secondary=COALESCE(excluded.result_secondary, lookup_records.result_secondary),
                extra_info=COALESCE(excluded.extra_info, lookup_records.extra_info),
                fetched_at=COALESCE(excluded.fetched_at, lookup_records.fetched_at)",
            params![module.as_str(), key, name, birth_date, result_primary, result_secondary, extra_info,
                status.filter(|value| !value.trim().is_empty()).unwrap_or_else(|| if result_primary.is_some() { "done".to_string() } else { "wait".to_string() }), fetched_at],
        ).map_err(|error| error.to_string())?;
        if !exists {
            imported += 1;
        }
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(imported)
}
