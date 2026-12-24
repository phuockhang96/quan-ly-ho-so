use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LookupModule {
    Gdt,
    Mst,
    Bhyt,
}

impl LookupModule {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Gdt => "gdt",
            Self::Mst => "mst",
            Self::Bhyt => "bhyt",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LookupRecord {
    pub id: i64,
    pub module: String,
    pub subject_key: String,
    pub subject_name: Option<String>,
    pub birth_date: Option<String>,
    pub result_primary: Option<String>,
    pub result_secondary: Option<String>,
    pub extra_info: Option<String>,
    pub status: String,
    pub fetched_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LookupStats {
    pub total: i64,
    pub pending: i64,
    pub retry: i64,
    pub done: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LookupHistory {
    pub attempt_no: i64,
    pub result_primary: Option<String>,
    pub result_secondary: Option<String>,
    pub extra_info: Option<String>,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportSummary {
    pub total_rows: usize,
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
}

#[derive(Debug, Deserialize)]
pub struct SaveResultInput {
    pub module: LookupModule,
    pub record_id: i64,
    pub result_primary: String,
    pub result_secondary: Option<String>,
    pub extra_info: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AddSubjectInput {
    pub module: LookupModule,
    pub subject_key: String,
    pub subject_name: Option<String>,
    pub birth_date: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FillLookupInput {
    pub module: LookupModule,
    pub subject_key: String,
    pub subject_name: Option<String>,
    pub birth_date: Option<String>,
}
