import { BlobReader, BlobWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'

export class ArchivePasswordError extends Error {
  constructor(message = 'This archive is password-protected.') {
    super(message)
    this.name = 'ArchivePasswordError'
  }
}

export interface ArchiveEntry {
  id: string
  path: string
  name: string
  size: number
  isDir: boolean
  bytes: Uint8Array
}

const MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024 // 256 MB cap against zip/gzip bombs
const MAX_ARCHIVE_ENTRIES = 5000

function sanitizeArchivePath(rawPath: string): string {
  const normalized = rawPath
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:/, '')
    .replace(/^\/+/, '')
  const safeParts = normalized
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p !== '' && p !== '.' && p !== '..')
  return safeParts.join('/')
}

async function gunzipBuffer(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support native GZIP decompression.')
  }
  const stream = new Blob([data.slice()]).stream().pipeThrough(
    new DecompressionStream('gzip'),
  )
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > MAX_DECOMPRESSED_BYTES) {
          await reader.cancel()
          throw new Error('GZIP archive exceeds the 256 MB safe decompression limit.')
        }
        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function gzipBuffer(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('This browser does not support native GZIP compression.')
  }
  const stream = new Blob([data.slice()]).stream().pipeThrough(
    new CompressionStream('gzip'),
  )
  const buf = await new Response(stream).arrayBuffer()
  return new Uint8Array(buf)
}

function readCString(bytes: Uint8Array, start: number, length: number): string {
  let end = start
  const max = Math.min(bytes.length, start + length)
  while (end < max && bytes[end] !== 0) end++
  return new TextDecoder('utf-8').decode(bytes.subarray(start, end))
}

function parseTarBuffer(data: Uint8Array): ArchiveEntry[] {
  const entries: ArchiveEntry[] = []
  let offset = 0
  let idx = 0
  let totalBytes = 0

  while (offset + 512 <= data.length) {
    if (entries.length >= MAX_ARCHIVE_ENTRIES) {
      throw new Error(`Archive exceeds the ${MAX_ARCHIVE_ENTRIES} entry safety limit.`)
    }
    // Check for two 512-byte zero blocks (EOF)
    let allZero = true
    for (let i = 0; i < 512; i++) {
      if (data[offset + i] !== 0) {
        allZero = false
        break
      }
    }
    if (allZero) break

    const rawName = readCString(data, offset, 100)
    const sizeOctal = readCString(data, offset + 124, 12).trim()
    const typeFlag = String.fromCharCode(data[offset + 156])
    const prefix = readCString(data, offset + 345, 155)
    const fullPath = (prefix ? `${prefix}/${rawName}` : rawName).replace(/^\.?\//, '')

    if (sizeOctal && !/^[0-7\s]+$/.test(sizeOctal)) {
      throw new Error('Invalid TAR header: malformed file size field.')
    }
    const size = sizeOctal ? parseInt(sizeOctal, 8) : 0
    if (!Number.isFinite(size) || size < 0 || offset + 512 + size > data.length) {
      throw new Error('Invalid TAR header: entry size is out of bounds.')
    }

    offset += 512
    const fileBytes = data.slice(offset, offset + size)
    offset += Math.ceil(size / 512) * 512

    // Skip PAX extended headers ('x', 'g')
    if (typeFlag === 'x' || typeFlag === 'g' || !fullPath) continue

    const isDir = typeFlag === '5' || fullPath.endsWith('/')
    const cleanPath = sanitizeArchivePath(fullPath)
    if (!cleanPath) continue

    if (!isDir) {
      totalBytes += fileBytes.byteLength
      if (totalBytes > MAX_DECOMPRESSED_BYTES) {
        throw new Error('TAR archive exceeds the 256 MB safe extraction limit.')
      }
    }

    const parts = cleanPath.split('/')
    entries.push({
      id: `tar_${idx++}`,
      path: cleanPath,
      name: parts[parts.length - 1] || cleanPath,
      size: isDir ? 0 : fileBytes.byteLength,
      isDir,
      bytes: isDir ? new Uint8Array(0) : fileBytes,
    })
  }
  return entries
}

function writeTarString(buf: Uint8Array, offset: number, str: string, maxLen: number) {
  const encoded = new TextEncoder().encode(str)
  buf.set(encoded.subarray(0, maxLen), offset)
}

function createTarBuffer(entries: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const blocks: Uint8Array[] = []

  for (const entry of entries) {
    const safePath = sanitizeArchivePath(entry.name)
    if (!safePath) continue
    const cleanName = safePath.slice(0, 99)
    const header = new Uint8Array(512)
    writeTarString(header, 0, cleanName, 100)
    writeTarString(header, 100, '0000644\0', 8)
    writeTarString(header, 108, '0000000\0', 8)
    writeTarString(header, 116, '0000000\0', 8)
    const sizeOctal = entry.bytes.byteLength.toString(8).padStart(11, '0') + '\0'
    writeTarString(header, 124, sizeOctal, 12)
    const mtimeOctal = Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0'
    writeTarString(header, 136, mtimeOctal, 12)
    // Checksum field filled with spaces before calculation
    header.fill(0x20, 148, 156)
    header[156] = '0'.charCodeAt(0)
    writeTarString(header, 257, 'ustar\0', 6)
    writeTarString(header, 263, '00', 2)

    let checksum = 0
    for (let i = 0; i < 512; i++) checksum += header[i]
    const chkStr = checksum.toString(8).padStart(6, '0') + '\0 '
    writeTarString(header, 148, chkStr, 8)

    blocks.push(header)
    if (entry.bytes.byteLength > 0) {
      const paddedLen = Math.ceil(entry.bytes.byteLength / 512) * 512
      const padded = new Uint8Array(paddedLen)
      padded.set(entry.bytes)
      blocks.push(padded)
    }
  }

  // Two 512-byte zero blocks mark EOF
  blocks.push(new Uint8Array(1024))

  const totalLen = blocks.reduce((acc, b) => acc + b.byteLength, 0)
  const out = new Uint8Array(totalLen)
  let pos = 0
  for (const b of blocks) {
    out.set(b, pos)
    pos += b.byteLength
  }
  return out
}

export async function inspectArchiveFile(
  file: File,
  password?: string,
): Promise<ArchiveEntry[]> {
  const lower = file.name.toLowerCase()

  if (lower.endsWith('.zip')) {
    const reader = new ZipReader(new BlobReader(file), {
      password: password || undefined,
    })
    try {
      const zipEntries = await reader.getEntries()
      if (zipEntries.length > MAX_ARCHIVE_ENTRIES) {
        throw new Error(`Archive exceeds the ${MAX_ARCHIVE_ENTRIES} entry safety limit.`)
      }
      const hasEncrypted = zipEntries.some((e) => e.encrypted)
      if (hasEncrypted && !password) {
        throw new ArchivePasswordError('This ZIP archive is password-protected. Enter the password to unlock.')
      }

      const entries: ArchiveEntry[] = []
      let idx = 0
      let totalBytes = 0
      for (const ze of zipEntries) {
        const isDir = ze.directory
        const cleanPath = sanitizeArchivePath(ze.filename)
        if (!cleanPath) continue

        if (!isDir && ze.uncompressedSize > 0 && totalBytes + ze.uncompressedSize > MAX_DECOMPRESSED_BYTES) {
          throw new Error('ZIP archive exceeds the 256 MB safe decompression limit.')
        }

        let bytes = new Uint8Array(0)
        if (!isDir && ze.getData) {
          try {
            bytes = await ze.getData(new Uint8ArrayWriter(), {
              password: password || undefined,
            })
          } catch {
            if (ze.encrypted) {
              throw new ArchivePasswordError('Incorrect password for this encrypted ZIP archive.')
            }
            throw new Error(`Failed to extract "${cleanPath}" (archive entry may be corrupted).`)
          }
          totalBytes += bytes.byteLength
          if (totalBytes > MAX_DECOMPRESSED_BYTES) {
            throw new Error('ZIP archive exceeds the 256 MB safe decompression limit.')
          }
        }
        const parts = cleanPath.split('/')
        entries.push({
          id: `zip_${idx++}`,
          path: cleanPath,
          name: parts[parts.length - 1] || cleanPath,
          size: bytes.byteLength,
          isDir,
          bytes,
        })
      }
      return entries.sort((a, b) => a.path.localeCompare(b.path))
    } finally {
      await reader.close()
    }
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer())

  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
    const tarBytes = await gunzipBuffer(rawBytes)
    return parseTarBuffer(tarBytes)
  }

  if (lower.endsWith('.tar')) {
    return parseTarBuffer(rawBytes)
  }

  if (lower.endsWith('.gz')) {
    const decompressed = await gunzipBuffer(rawBytes)
    const innerName = file.name.replace(/\.gz$/i, '') || 'extracted_file'
    return [
      {
        id: 'gz_0',
        path: innerName,
        name: innerName,
        size: decompressed.byteLength,
        isDir: false,
        bytes: decompressed,
      },
    ]
  }

  throw new Error('Unsupported archive format. Supported: .zip, .tar, .tar.gz, .tgz, .gz')
}

export async function createArchiveBlob(
  entries: { name: string; bytes: Uint8Array }[],
  format: 'zip' | 'tar' | 'tar.gz',
  password?: string,
): Promise<Blob> {
  if (format === 'zip') {
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      password: password?.trim() || undefined,
    })
    for (const e of entries) {
      const safeName = sanitizeArchivePath(e.name)
      if (!safeName) continue
      await writer.add(safeName, new Uint8ArrayReader(e.bytes))
    }
    return writer.close()
  }

  const tarBytes = createTarBuffer(entries)
  if (format === 'tar') {
    return new Blob([tarBytes.slice()], { type: 'application/x-tar' })
  }

  const gzBytes = await gzipBuffer(tarBytes)
  return new Blob([gzBytes.slice()], { type: 'application/gzip' })
}
