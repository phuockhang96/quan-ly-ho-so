import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import type { LookupRecord, LookupSubjectInput, LookupPageResult } from '@shared/types'
import { guidedFields, guidedPageScript, guidedSubmitObserver } from './guidedPage'
import { automatedLookupResult } from './lookupResult'

const gdt: LookupSubjectInput = { module:'gdt',subjectKey:'000000001' }
const bhyt: LookupSubjectInput = { module:'bhyt',subjectKey:'0000000001',subjectName:'NGƯỜI THỬ',birthDate:'01/01/2000' }
function inspect(input: LookupSubjectInput, options: {
  mismatch?: boolean; body?: string; rows?: string[][]; result?: string; submitted?: boolean
} = {}): LookupPageResult {
  const element = (innerText:string) => ({innerText, getClientRects:()=>[1]})
  const document = {
    title:'Tra cứu', body:{innerText:options.body??''},
    querySelector: (selector:string) => selector === '.ketqua-tracuu'
      ? options.result === undefined ? null : element(options.result)
      : {value: options.mismatch ? 'wrong' : selector==='#txtHoTen' ? input.subjectName : selector==='#txtNgaySinh' ? input.birthDate : input.subjectKey},
    querySelectorAll: () => (options.rows??[]).map(cells=>({...element(''),querySelectorAll:()=>cells.map(element)}))
  }
  return runInNewContext('(function(){'+guidedPageScript(input)+'})()',{
    document,window:{__wellcomSubmitted:options.submitted},getComputedStyle:()=>({visibility:'visible'})
  }) as LookupPageResult
}

describe('official lookup page inspection',()=>{
  it('uses the official ID and tax-number fields',()=>{
    expect(guidedFields(gdt)).toEqual([['input[name="cmt"]','000000001']])
    expect(guidedFields({...gdt,subjectKey:'0000000001'})).toEqual([['input[name="mst"], #mst','0000000001']])
  })
  it('waits for human submission and never reads verification input',()=>{
    expect(inspect(gdt)).toMatchObject({state:'waiting',submitted:false})
    expect(inspect(gdt,{submitted:true})).toMatchObject({state:'waiting',submitted:true})
    expect(guidedSubmitObserver('gdt')).toContain('event.isTrusted')
    expect(guidedSubmitObserver('bhyt')).toContain('#btnTraCuu')
  })
  it('requires exact identity and parses a single GDT result',()=>{
    const rows=[['1','1234567890','TEST NAME','TEST AGENCY','Hoạt động']]
    expect(inspect(gdt,{rows,mismatch:true})).toMatchObject({state:'waiting'})
    expect(inspect(gdt,{rows})).toEqual({state:'ready',draft:{resultPrimary:'1234567890',resultSecondary:'TEST NAME',extraInfo:'TEST AGENCY | Hoạt động'}})
    expect(inspect(gdt,{rows:[...rows,['2','1234567891','OTHER']]})).toMatchObject({state:'review',reason:'ambiguous'})
    expect(inspect(gdt,{rows:[['Không tìm thấy người nộp thuế']]})).toEqual({state:'ready',draft:{resultPrimary:'KHÔNG CÓ KẾT QUẢ'}})
  })
  it('distinguishes CAPTCHA, service limits and blank pages',()=>{
    expect(inspect(gdt,{body:'Mã xác nhận không đúng'})).toMatchObject({state:'review',reason:'verification'})
    expect(inspect(bhyt,{body:'Hệ thống đang bận'})).toMatchObject({state:'review',reason:'rate_limit'})
    expect(inspect(bhyt,{result:''})).toMatchObject({state:'waiting'})
  })
  it('requires matching BHYT identity and a meaningful scoped result',()=>{
    const result='Giá trị sử dụng thẻ: từ ngày 01/01/2026 đến ngày 31/12/2026'
    expect(inspect(bhyt,{result,mismatch:true})).toMatchObject({state:'waiting'})
    expect(inspect(bhyt,{result:'Mã thẻ / họ tên / thời hạn'})).toMatchObject({state:'waiting'})
    expect(inspect(bhyt,{result})).toEqual({state:'ready',draft:{resultPrimary:result}})
  })
  it('preserves first BHYT result and GDT name/agency in the saved draft',()=>{
    const row={id:1,module:'bhyt',subjectKey:'TEST',subjectName:'TEST',birthDate:'01/01/2000',status:'retry',resultPrimary:'FIRST',resultSecondary:null,extraInfo:null,createdAt:'',fetchedAt:null} as LookupRecord
    expect(automatedLookupResult(row,{resultPrimary:'SECOND'})).toMatchObject({resultPrimary:'FIRST',resultSecondary:'SECOND'})
    expect(automatedLookupResult({...row,module:'gdt'},{resultPrimary:'1234567890',resultSecondary:'NAME',extraInfo:'AGENCY'})).toMatchObject({resultPrimary:'1234567890',resultSecondary:'NAME',extraInfo:'AGENCY'})
  })
})
