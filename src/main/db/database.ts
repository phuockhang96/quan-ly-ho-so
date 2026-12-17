import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { SCHEMA_SQL } from './schema'

const MAX_BACKUPS = 10
let cachedSqlJs: SqlJsStatic | null = null

export function resolveSqlWasmPath(): string {
  const candidates: string[] = []
  if (typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0) {
    candidates.push(path.join(process.resourcesPath, 'sql-wasm.wasm'))
  }
  candidates.push(path.join(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm'))
  try {
    const req = createRequire(import.meta.url)
    candidates.push(req.resolve('sql.js/dist/sql-wasm.wasm'))
  } catch {
    // Fallback to relative paths below
  }
  candidates.push(path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'))

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }
  throw new Error('Không tìm thấy tệp sql-wasm.wasm để khởi tạo cơ sở dữ liệu.')
}

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!cachedSqlJs) {
    const wasmPath = resolveSqlWasmPath()
    const buf = fs.readFileSync(wasmPath)
    const wasmBinary = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
    cachedSqlJs = await initSqlJs({
      wasmBinary,
      locateFile: () => wasmPath
    })
  }
  return cachedSqlJs
}

export class AppDatabase {
  public readonly userDataDir: string
  public readonly dbPath: string
  public readonly backupsDir: string
  public readonly attachmentsDir: string
  private db: Database

  private constructor(userDataDir: string, db: Database) {
    this.userDataDir = userDataDir
    this.dbPath = path.join(userDataDir, 'data.db')
    this.backupsDir = path.join(userDataDir, 'backups')
    this.attachmentsDir = path.join(userDataDir, 'attachments')
    this.db = db
  }

  public static async open(userDataDir: string): Promise<AppDatabase> {
    fs.mkdirSync(userDataDir, { recursive: true })
    const dbPath = path.join(userDataDir, 'data.db')
    const SQL = await getSqlJs()
    let db: Database
    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath)
      db = new SQL.Database(new Uint8Array(buffer))
    } else {
      db = new SQL.Database()
    }
    db.exec(SCHEMA_SQL)
    const instance = new AppDatabase(userDataDir, db)
    fs.mkdirSync(instance.backupsDir, { recursive: true })
    fs.mkdirSync(instance.attachmentsDir, { recursive: true })
    if (!fs.existsSync(dbPath)) {
      instance.save()
    }
    return instance
  }

  public get raw(): Database {
    return this.db
  }

  public save(): void {
    const data = this.db.export()
    const tmpPath = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`
    const fd = fs.openSync(tmpPath, 'w')
    try {
      fs.writeSync(fd, data)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmpPath, this.dbPath)
  }

  public createBackup(): string | null {
    if (!fs.existsSync(this.dbPath)) {
      return null
    }
    fs.mkdirSync(this.backupsDir, { recursive: true })
    const now = new Date()
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '-',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
      '-',
      String(now.getMilliseconds()).padStart(3, '0')
    ].join('')
    const backupFile = path.join(this.backupsDir, `data-${stamp}.db`)
    fs.copyFileSync(this.dbPath, backupFile)
    this.pruneBackups()
    return backupFile
  }

  private pruneBackups(): void {
    const files = fs
      .readdirSync(this.backupsDir)
      .filter((f) => f.startsWith('data-') && f.endsWith('.db'))
      .sort()
    if (files.length > MAX_BACKUPS) {
      const toDelete = files.slice(0, files.length - MAX_BACKUPS)
      for (const file of toDelete) {
        fs.rmSync(path.join(this.backupsDir, file), { force: true })
      }
    }
  }

  public runTransaction<T>(fn: () => T): T {
    this.db.run('BEGIN TRANSACTION')
    try {
      const result = fn()
      this.db.run('COMMIT')
      this.save()
      return result
    } catch (error) {
      try {
        this.db.run('ROLLBACK')
      } catch {
        // Ignore rollback failure when transaction is already inactive
      }
      throw error
    }
  }

  public close(): void {
    this.db.close()
  }
}
