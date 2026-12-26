export const BANK_COLUMNS = [
  'SỐ HĐ',
  'TÊN KH',
  'TÊN',
  'CODE',
  'TC',
  'NGÀY TÁC ĐỘNG',
  'MÃ CODE',
  'TÌNH TRẠNG TÁC ĐỘNG',
  'SỐ TIỀN HẸN',
  'NGÀY HẸN TT',
  'LINK FACE',
  'CMND/CCCD',
  'NGÀY SINH',
  'TỈNH HỘ KHẨU',
  'TỈNH SAU SÁP NHẬP',
  'CC NEW',
  'CCCD NEW',
  'CÒN LÀM',
  'MÃ BHYT ĐẦY ĐỦ',
  'MÃ',
  'HR',
  'PHÂN LOẠI ID',
  'NGÀY GIẢI NGÂN',
  'NỢ GỐC',
  'GỐC + 10% Lãi',
  'TỔNG NỢ',
  'NGÀY TT GẦN NHẤT',
  'SỐ TIỀN THANH TOÁN GẦN NHẤT',
  'NGÀY DPD',
  'DPD',
  'KHU VỰC',
  'PORT',
  'NGÂN HÀNG',
  'T1, T2-T6',
  'SLTT SAU BÁN NỢ',
  'SLTT TRƯỚC BÁN NỢ',
  'SĐT KH',
  'TÊN TC1',
  'SĐT TC1',
  'TÊN TC2',
  'SĐT TC2',
  'TÊN TC3',
  'SĐT TC3',
  'SMS1',
  'SMS2'
] as const

export type BankColumn = (typeof BANK_COLUMNS)[number]

export type BankData = Partial<Record<BankColumn, string | number | null>>

export const DATE_COLUMNS = new Set<BankColumn>([
  'NGÀY TÁC ĐỘNG',
  'NGÀY HẸN TT',
  'NGÀY SINH',
  'NGÀY GIẢI NGÂN',
  'NGÀY TT GẦN NHẤT',
  'NGÀY DPD'
])

export const MONEY_COLUMNS = new Set<BankColumn>([
  'SỐ TIỀN HẸN',
  'NỢ GỐC',
  'GỐC + 10% Lãi',
  'TỔNG NỢ',
  'SỐ TIỀN THANH TOÁN GẦN NHẤT'
])

export const NUMERIC_COLUMNS = new Set<BankColumn>([
  'DPD',
  'SLTT SAU BÁN NỢ',
  'SLTT TRƯỚC BÁN NỢ'
])

export const PHONE_COLUMNS = new Set<BankColumn>([
  'SĐT KH',
  'SĐT TC1',
  'SĐT TC2',
  'SĐT TC3'
])

export const SENSITIVE_COLUMNS = new Set<BankColumn>([
  'CMND/CCCD',
  'CC NEW',
  'CCCD NEW',
  'MÃ BHYT ĐẦY ĐỦ',
  'LINK FACE',
  'TÊN TC1',
  'SĐT TC1',
  'TÊN TC2',
  'SĐT TC2',
  'TÊN TC3',
  'SĐT TC3'
])

export const PLAIN_TEXT_ONLY_COLUMNS = new Set<BankColumn>(['LINK FACE'])

export interface BankFieldGroup {
  id: 'hop_dong_du_no' | 'thanh_toan' | 'ca_nhan' | 'lien_he'
  title: string
  columns: readonly BankColumn[]
}

export const BANK_FIELD_GROUPS: readonly BankFieldGroup[] = [
  {
    id: 'hop_dong_du_no',
    title: 'Hợp đồng & Dư nợ',
    columns: [
      'SỐ HĐ',
      'NGÂN HÀNG',
      'PORT',
      'KHU VỰC',
      'NGÀY GIẢI NGÂN',
      'NỢ GỐC',
      'GỐC + 10% Lãi',
      'TỔNG NỢ',
      'NGÀY DPD',
      'DPD',
      'T1, T2-T6',
      'CODE',
      'MÃ CODE',
      'TC',
      'TÌNH TRẠNG TÁC ĐỘNG',
      'NGÀY TÁC ĐỘNG',
      'SỐ TIỀN HẸN',
      'NGÀY HẸN TT'
    ]
  },
  {
    id: 'thanh_toan',
    title: 'Thanh toán',
    columns: [
      'NGÀY TT GẦN NHẤT',
      'SỐ TIỀN THANH TOÁN GẦN NHẤT',
      'SLTT SAU BÁN NỢ',
      'SLTT TRƯỚC BÁN NỢ'
    ]
  },
  {
    id: 'ca_nhan',
    title: 'Thông tin cá nhân',
    columns: [
      'TÊN KH',
      'TÊN',
      'NGÀY SINH',
      'CMND/CCCD',
      'CC NEW',
      'CCCD NEW',
      'TỈNH HỘ KHẨU',
      'TỈNH SAU SÁP NHẬP',
      'CÒN LÀM',
      'MÃ BHYT ĐẦY ĐỦ',
      'MÃ',
      'HR',
      'PHÂN LOẠI ID'
    ]
  },
  {
    id: 'lien_he',
    title: 'Thông tin liên hệ (từ hồ sơ ngân hàng)',
    columns: [
      'SĐT KH',
      'LINK FACE',
      'SMS1',
      'SMS2',
      'TÊN TC1',
      'SĐT TC1',
      'TÊN TC2',
      'SĐT TC2',
      'TÊN TC3',
      'SĐT TC3'
    ]
  }
] as const

export const ALLOWED_UPDATE_FIELDS = [
  'sdt_moi',
  'dia_chi_lien_he',
  'khung_gio_lien_he',
  'tinh_hinh_kh_trinh_bay',
  'de_xuat_tra_no'
] as const

export type CustomerUpdateField = (typeof ALLOWED_UPDATE_FIELDS)[number]

export const CUSTOMER_UPDATE_FIELD_META: Record<
  CustomerUpdateField,
  { label: string; placeholder: string; multiline?: boolean }
> = {
  sdt_moi: {
    label: 'Số điện thoại liên hệ mới',
    placeholder: 'VD: 0901234567 (do khách hàng cung cấp)'
  },
  dia_chi_lien_he: {
    label: 'Địa chỉ liên hệ hiện tại',
    placeholder: 'Nhập địa chỉ do khách hàng tự cung cấp'
  },
  khung_gio_lien_he: {
    label: 'Khung giờ tiện liên hệ',
    placeholder: 'VD: 18:00 - 20:00 các ngày trong tuần'
  },
  tinh_hinh_kh_trinh_bay: {
    label: 'Tình hình khách hàng tự trình bày',
    placeholder: 'Ghi nhận hoàn cảnh, thu nhập hoặc khó khăn do khách hàng trình bày',
    multiline: true
  },
  de_xuat_tra_no: {
    label: 'Đề xuất phương án trả nợ',
    placeholder: 'Ghi nhận đề xuất trả góp, giãn nợ hoặc lịch thanh toán của khách hàng',
    multiline: true
  }
}

export function normalizeHeaderName(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

const NORMALIZED_COLUMN_MAP = new Map<string, BankColumn>(
  BANK_COLUMNS.map((col) => [normalizeHeaderName(col), col])
)

export function matchBankColumn(rawHeader: string): BankColumn | null {
  const normalized = normalizeHeaderName(rawHeader)
  return NORMALIZED_COLUMN_MAP.get(normalized) ?? null
}
