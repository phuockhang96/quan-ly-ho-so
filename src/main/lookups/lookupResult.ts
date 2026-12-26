import type { LookupDraft, LookupRecord, SaveLookupResultInput } from '@shared/types'

/** Preserve the first BHYT observation when rechecking for comparison. */
export function automatedLookupResult(current: LookupRecord, draft: LookupDraft): SaveLookupResultInput {
  const second = current.module === 'bhyt' && Boolean(current.resultPrimary) &&
    !/timeout|error|lỗi|captcha/i.test(current.resultPrimary ?? '')
  return {
    recordId: current.id,
    resultPrimary: second ? current.resultPrimary! : draft.resultPrimary,
    resultSecondary: current.module === 'gdt'
      ? draft.resultSecondary ?? current.subjectName ?? null
      : second ? draft.resultPrimary : draft.resultSecondary ?? current.resultSecondary,
    extraInfo: draft.extraInfo ?? current.extraInfo
  }
}
