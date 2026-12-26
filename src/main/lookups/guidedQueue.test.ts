import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { searchGuidedLookup } from './pages'
import { MstQueueRunner } from './mstQueue'
import type { LookupDraft, LookupRecord, LookupModule } from '@shared/types'

vi.mock('node:timers/promises',()=>({setTimeout: async (_ms:number,_value:unknown,options?:{signal?:AbortSignal})=>{
  options?.signal?.throwIfAborted()
}}))
function fakeContents(results: unknown[], origin='https://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp') {
  const contents = Object.assign(new EventEmitter(), {
    getURL: () => origin, isDestroyed: () => false, isLoadingMainFrame: () => false,
    loadURL: vi.fn(async()=>{}), stop: vi.fn(),
    executeJavaScript: vi.fn(async()=> {
      if (!results.length) throw Error('unexpected read')
      return results.shift()
    })
  })
  return contents
}
describe('guided queue verification lifecycle',()=>{
  it('waits for manual confirmation without navigating away, then returns the result',async()=>{
    const contents=fakeContents([
      {state:'waiting'},1,
      {state:'waiting',submitted:false},
      {state:'review',reason:'verification',message:'Mã xác nhận không đúng'},
      {state:'waiting',submitted:true},
      {state:'ready',draft:{resultPrimary:'1234567890',resultSecondary:'TEST'}}
    ])
    const phases:string[] = []
    const result=await searchGuidedLookup(contents as unknown as Electron.WebContents,
      {module:'gdt',subjectKey:'000000001'},new AbortController().signal,
      (phase)=>phases.push(phase))
    expect(result).toEqual({resultPrimary:'1234567890',resultSecondary:'TEST'})
    expect(contents.loadURL).toHaveBeenCalledTimes(1)
    expect(phases).toEqual(['verification','verification','running'])
    expect(contents.listenerCount('did-start-navigation')).toBe(0)
  })
  it('stops safely while awaiting a human verification',async()=>{
    const contents=fakeContents([{state:'waiting'},3],'https://baohiemxahoi.gov.vn/tracuu/Pages/tra-cuu-thoi-han-su-dung-the-bhyt.aspx')
    const controller=new AbortController()
    await expect(searchGuidedLookup(contents as unknown as Electron.WebContents,
      {module:'bhyt',subjectKey:'0000000001',subjectName:'TEST',birthDate:'01/01/2000'},
      controller.signal,()=>controller.abort())).rejects.toMatchObject({name:'AbortError'})
    expect(contents.loadURL).toHaveBeenCalledTimes(1)
  })
  it('keeps GDT and BHYT result drafts separate and automatically moves to next record',async()=>{
    const make=(module:LookupModule) => {
      const rows:LookupRecord[]=[1,2].map(id=>({id,module,subjectKey:module+id,subjectName:'TEST',birthDate:'01/01/2000',status:'wait',resultPrimary:null,resultSecondary:null,extraInfo:null,createdAt:'',fetchedAt:null}))
      const saved:LookupDraft[]=[]
      const phases:string[]=[]
      const runner=new MstQueueRunner<LookupDraft>({
        module,records:()=>rows.map(r=>({...r})),
        lookup:async(key,_signal,record,progress)=>{
          expect(record.module).toBe(module)
          progress('verification','Chờ xác minh'); await Promise.resolve()
          return {resultPrimary:key,resultSecondary:module==='gdt'?'NAME':undefined}
        },
        inspect:async()=>({state:'waiting'}),retry:id=>{rows.find(r=>r.id===id)!.status='retry'},
        save:(id,result)=>{rows.find(r=>r.id===id)!.status='done';saved.push(result)},
        publish:s=>phases.push(s.phase),sleep:async()=>{await Promise.resolve()}
      })
      return {runner,saved,phases}
    }
    const gdt=make('gdt'),bhyt=make('bhyt')
    gdt.runner.start();bhyt.runner.start()
    await Promise.all([gdt.runner.settled(),bhyt.runner.settled()])
    expect(gdt.saved.map(x=>x.resultPrimary)).toEqual(['gdt1','gdt2'])
    expect(bhyt.saved.map(x=>x.resultPrimary)).toEqual(['bhyt1','bhyt2'])
    expect(gdt.phases).toContain('verification');expect(bhyt.phases).toContain('verification')
    expect(gdt.runner.snapshot().phase).toBe('completed')
    expect(bhyt.runner.snapshot().phase).toBe('completed')
  })
})
