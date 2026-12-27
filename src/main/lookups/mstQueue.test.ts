import { describe, expect, it } from 'vitest'
import type { LookupRecord, LookupPageResult, MstQueueState } from '@shared/types'
import { MstLookupError, MstQueueRunner } from './mstQueue'

function fixture(keys: string[], lookup: (key: string, attempt: number, signal: AbortSignal) => Promise<string>, options: {
  inspect?: (key: string) => Promise<LookupPageResult>
  changed?: (state: MstQueueState, rows: LookupRecord[], runner: MstQueueRunner) => void
} = {}) {
  let now = 0
  const rows: LookupRecord[] = keys.map((key, i) => ({
    id: i + 1, module: 'mst', subjectKey: key, subjectName: null, birthDate: null,
    status: 'wait', resultPrimary: null, resultSecondary: null, extraInfo: null, createdAt: '', fetchedAt: null
  }))
  const calls: {key:string; at:number}[] = []
  const attempts = new Map<string, number>()
  const reasons = new Map<number, string>()
  const states: MstQueueState[] = []
  const runner = new MstQueueRunner({
    records: () => rows.map(row => ({ ...row })),
    lookup: (key, signal) => {
      calls.push({ key, at: now })
      const n = (attempts.get(key) ?? 0) + 1
      attempts.set(key, n)
      return lookup(key,n,signal)
    },
    inspect: options.inspect ?? (async () => ({ state: 'waiting' })),
    save: (id, result) => { const row = rows.find(r => r.id === id)!; row.status = 'done'; row.resultPrimary = result },
    retry: (id, reason) => { rows.find(r => r.id === id)!.status = 'retry'; reasons.set(id, reason ?? '') },
    publish: state => { states.push(state); options.changed?.(state,rows,runner) },
    now: () => now,
    sleep: async (ms, signal) => { signal.throwIfAborted(); now += ms; await Promise.resolve() }
  })
  return { runner, rows, calls, states, reasons }
}
const timeout = () => new MstLookupError('transient','timeout')
describe('main-process MST queue', () => {
  it('keeps processing after consecutive errors and retries until every record succeeds', async () => {
    const f = fixture(['A','B','C'], async (key,n) => {
      if ((key === 'A' && n < 3) || (key === 'B' && n < 2)) throw timeout()
      return 'result-' + key
    })
    f.runner.start()
    f.runner.start() // a second UI start cannot create a duplicate queue
    await f.runner.settled()
    expect(f.calls.map(c=>c.key)).toEqual(['A','B','C','A','B','A'])
    expect(f.rows.every(r=>r.status==='done')).toBe(true)
    expect(f.states.some(s=>s.phase==='retrying')).toBe(true)
    expect(f.calls.filter(c=>c.key==='A')[1].at).toBeGreaterThanOrEqual(10000)
    expect(f.runner.snapshot()).toMatchObject({active:false,phase:'completed',remaining:0,completed:3})
  })
  it('honors an explicit rate limit for the entire queue', async () => {
    const f = fixture(['A','B'], async (key,n) => {
      if (key==='A' && n===1) throw new MstLookupError('rate_limit','429')
      return 'result-'+key
    })
    f.runner.start()
    await f.runner.settled()
    expect(f.calls[1].at).toBeGreaterThanOrEqual(60000)
    expect(f.rows.every(r=>r.status==='done')).toBe(true)
  })
  it('does not stall fresh records on one transient failure and stops retrying after three attempts', async () => {
    const f = fixture(['A','B'], async key => {
      if (key === 'A') throw timeout()
      return 'result-B'
    })
    f.runner.start()
    // The unresolved row requires review; stop the active review loop after it appears.
    for (let i = 0; i < 1000 && f.runner.snapshot().phase !== 'review'; i++) await Promise.resolve()
    expect(f.runner.snapshot().phase).toBe('review')
    expect(f.calls.map(c => c.key)).toEqual(['A','B','A','A'])
    expect(f.rows[1].status).toBe('done')
    expect(f.rows[0].status).toBe('retry')
    expect(f.reasons.get(1)).toContain('Cần kiểm tra: Đã thử 3 lần.')
    f.runner.stop()
    await f.runner.settled()
  })
  it('never sends new requests while verification is active and continues after it clears', async () => {
    let inspections = 0
    const f = fixture(['A','B'], async (key,n) => {
      if (key==='A' && n===1) throw new MstLookupError('verification','CAPTCHA')
      return 'result-'+key
    }, {
      inspect: async () => ++inspections < 3 ? {state:'review',reason:'verification',message:'CAPTCHA'} : {state:'waiting'}
    })
    f.runner.start()
    await f.runner.settled()
    expect(inspections).toBe(4)
    expect(f.calls[1].at).toBeGreaterThanOrEqual(12000)
    expect(f.rows.every(r=>r.status==='done')).toBe(true)
  })
  it('isolates ambiguous records instead of fabricating results; accepts a manual resolution', async () => {
    const f = fixture(['A','B'], async key => {
      if (key==='A') throw new MstLookupError('ambiguous','multiple results')
      return 'result-'+key
    }, {
      changed: (state, rows) => {
        if (state.phase==='review') { rows[0].status='done'; rows[0].resultPrimary='manual' }
      }
    })
    f.runner.start()
    await f.runner.settled()
    expect(f.calls.map(c=>c.key)).toEqual(['A','B'])
    expect(f.rows[0].resultPrimary).toBe('manual')
    expect(f.runner.snapshot().phase).toBe('completed')
  })
  it('stops explicitly without saving an in-flight result after cancellation', async () => {
    let release!: (value:string)=>void
    const f = fixture(['A','B'], () => new Promise(resolve => { release=resolve }))
    f.runner.start()
    f.runner.stop()
    release('late result')
    await f.runner.settled()
    expect(f.rows.every(r=>r.status==='wait')).toBe(true)
    expect(f.runner.snapshot()).toMatchObject({active:false,phase:'stopped'})
  })
  it('picks up new records added while another tab is being used', async () => {
    const f = fixture(['A'], async key => 'result-'+key, {
      changed: (state, rows) => {
        if (state.completed===1 && rows.length===1) rows.push({...rows[0],id:2,subjectKey:'B',status:'wait',resultPrimary:null})
      }
    })
    f.runner.start()
    await f.runner.settled()
    expect(f.calls.map(c=>c.key)).toEqual(['A','B'])
    expect(f.runner.snapshot().phase).toBe('completed')
  })
})
