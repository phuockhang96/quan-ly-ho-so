export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  filename TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cccd TEXT UNIQUE,
  name TEXT NOT NULL,
  dob TEXT
);

CREATE TABLE IF NOT EXISTS contracts (
  so_hd TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  bank_data TEXT NOT NULL,
  first_batch_id INTEGER NOT NULL REFERENCES batches(id),
  last_batch_id INTEGER NOT NULL REFERENCES batches(id),
  status TEXT NOT NULL CHECK(status IN ('dang_xu_ly', 'khong_con_trong_dot_moi')),
  ten_kh TEXT,
  cccd TEXT,
  sdt_kh TEXT,
  tong_no REAL,
  no_goc REAL,
  dpd INTEGER,
  khu_vuc TEXT,
  port TEXT,
  ngan_hang TEXT,
  tinh_trang_tac_dong TEXT,
  ngay_hen_tt TEXT,
  so_tien_hen REAL
);

CREATE TABLE IF NOT EXISTS contract_snapshots (
  so_hd TEXT NOT NULL REFERENCES contracts(so_hd) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  bank_data TEXT NOT NULL,
  PRIMARY KEY (so_hd, batch_id)
);

CREATE TABLE IF NOT EXISTS contract_facebook_links (
  so_hd TEXT PRIMARY KEY REFERENCES contracts(so_hd) ON DELETE CASCADE,
  links_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  field TEXT NOT NULL CHECK(field IN (
    'sdt_moi',
    'dia_chi_lien_he',
    'khung_gio_lien_he',
    'tinh_hinh_kh_trinh_bay',
    'de_xuat_tra_no'
  )),
  value TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'khach_hang_cung_cap' CHECK(source = 'khach_hang_cung_cap'),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  so_hd TEXT NOT NULL REFERENCES contracts(so_hd) ON DELETE CASCADE,
  date TEXT NOT NULL,
  channel TEXT NOT NULL,
  result_code TEXT NOT NULL,
  promise_amount REAL,
  promise_date TEXT,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_filters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS potential_list (
  so_hd TEXT PRIMARY KEY REFERENCES contracts(so_hd) ON DELETE CASCADE,
  added_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lookup_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  module TEXT NOT NULL CHECK(module IN ('gdt', 'mst', 'bhyt')),
  subject_key TEXT NOT NULL,
  subject_name TEXT,
  birth_date TEXT,
  result_primary TEXT,
  result_secondary TEXT,
  extra_info TEXT,
  status TEXT NOT NULL DEFAULT 'wait' CHECK(status IN ('wait', 'retry', 'done')),
  created_at TEXT NOT NULL,
  fetched_at TEXT,
  UNIQUE(module, subject_key)
);

CREATE TABLE IF NOT EXISTS lookup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id INTEGER NOT NULL REFERENCES lookup_records(id) ON DELETE CASCADE,
  attempt_no INTEGER NOT NULL,
  result_primary TEXT,
  result_secondary TEXT,
  extra_info TEXT,
  fetched_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contracts_customer_id ON contracts(customer_id);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON contracts(status);
CREATE INDEX IF NOT EXISTS idx_contracts_last_batch_id ON contracts(last_batch_id);
CREATE INDEX IF NOT EXISTS idx_contracts_dpd ON contracts(dpd);
CREATE INDEX IF NOT EXISTS idx_contracts_tong_no ON contracts(tong_no);
CREATE INDEX IF NOT EXISTS idx_contracts_khu_vuc ON contracts(khu_vuc);
CREATE INDEX IF NOT EXISTS idx_contracts_port ON contracts(port);
CREATE INDEX IF NOT EXISTS idx_contracts_ngan_hang ON contracts(ngan_hang);
CREATE INDEX IF NOT EXISTS idx_contracts_tinh_trang ON contracts(tinh_trang_tac_dong);
CREATE INDEX IF NOT EXISTS idx_snapshots_batch_id ON contract_snapshots(batch_id);
CREATE INDEX IF NOT EXISTS idx_updates_customer_id ON customer_updates(customer_id);
CREATE INDEX IF NOT EXISTS idx_notes_customer_id ON notes(customer_id);
CREATE INDEX IF NOT EXISTS idx_attachments_customer_id ON attachments(customer_id);
CREATE INDEX IF NOT EXISTS idx_interactions_so_hd ON interactions(so_hd);
CREATE INDEX IF NOT EXISTS idx_lookup_records_module_status ON lookup_records(module, status);
CREATE INDEX IF NOT EXISTS idx_lookup_history_record_id ON lookup_history(record_id);
`
