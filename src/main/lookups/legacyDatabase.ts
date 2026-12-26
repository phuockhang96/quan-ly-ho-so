import { promises as fs } from 'node:fs'
import { buffer } from 'node:stream/consumers'
import yauzl from 'yauzl'
import type { LookupModule } from '@shared/types'

const databasePaths = {
  gdt: 'gdt/tool_core/gdt_data.db',
  mst: 'mst/core/mst_data.db',
  bhyt: 'bhyt/core/bhyt_data.db'
}
const maxBytes = 128 * 1024 * 1024
const pendingWrites = 'Dữ liệu còn trong tệp WAL. Hãy đóng công cụ cũ rồi chọn lại bản sao SQLite đã lưu đầy đủ.'

// Only stream the selected database. Never unpack executable files or browser profiles.
async function readZip(path: string, target: string): Promise<Buffer> {
  const archive = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (err, file) =>
      err ? reject(err) : resolve(file))
  })
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      let selected: yauzl.Entry | undefined
      archive.on('error', reject)
      archive.on('entry', (entry: yauzl.Entry) => {
        const name = entry.fileName.toLowerCase()
        if (name === target + '-wal' && entry.uncompressedSize > 0) return reject(new Error(pendingWrites))
        if (name === target) {
          if (selected) return reject(new Error('ZIP có nhiều bản sao cùng tên. Hãy chọn tệp .db riêng.'))
          if (entry.uncompressedSize > maxBytes) return reject(new Error('Tệp SQLite vượt quá 128 MB.'))
          selected = entry
        }
        archive.readEntry()
      })
      archive.once('end', () => {
        if (!selected) return reject(new Error(`Không tìm thấy ${target} trong ZIP. Hãy chọn đúng công cụ.`))
        archive.openReadStream(selected, (err, stream) => err ? reject(err) : resolve(buffer(stream)))
      })
      archive.readEntry()
    })
  } finally {
    archive.close()
  }
}

export async function readLegacyDatabase(module: LookupModule, path: string): Promise<Buffer> {
  let bytes: Buffer
  if (path.toLowerCase().endsWith('.zip')) {
    bytes = await readZip(path, databasePaths[module])
  } else {
    const wal = await fs.stat(path + '-wal').catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') throw err
      return null
    })
    if (wal?.size) throw new Error(pendingWrites)
    if ((await fs.stat(path)).size > maxBytes) throw new Error('Tệp SQLite vượt quá 128 MB.')
    bytes = await fs.readFile(path)
  }
  if (bytes.length < 100 || bytes.toString('ascii', 0, 16) !== 'SQLite format 3\0') {
    throw new Error('Dữ liệu đã chọn không phải là SQLite.')
  }
  // sql.js cannot open WAL mode. Adapt the standalone snapshot in memory only.
  if (bytes[18] === 2 && bytes[19] === 2) {
    bytes[18] = 1
    bytes[19] = 1
  }
  return bytes
}
