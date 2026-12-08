const codeExtensions: Record<string, string> = {
  ts: 'ts',
  tsx: 'tsx',
  typescript: 'ts',
  js: 'js',
  jsx: 'jsx',
  javascript: 'js',
  mjs: 'mjs',
  cjs: 'cjs',
  json: 'json',
  jsonc: 'jsonc',
  html: 'html',
  xml: 'xml',
  svg: 'svg',
  css: 'css',
  scss: 'scss',
  bash: 'sh',
  sh: 'sh',
  shell: 'sh',
  zsh: 'zsh',
  powershell: 'ps1',
  ps1: 'ps1',
  pwsh: 'ps1',
  py: 'py',
  python: 'py',
  go: 'go',
  rs: 'rs',
  rust: 'rs',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  cs: 'cs',
  csharp: 'cs',
  sql: 'sql',
  yaml: 'yaml',
  yml: 'yml',
  diff: 'diff',
  patch: 'patch',
  md: 'md',
  markdown: 'md',
  mermaid: 'mmd',
  toml: 'toml',
}

export function codeFilename(language: string): string {
  const normalized = language.trim().toLocaleLowerCase()
  const ext = Object.hasOwn(codeExtensions, normalized) ? codeExtensions[normalized]! : 'txt'
  return normalized === 'mermaid' ? `diagram.${ext}` : `snippet.${ext}`
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  downloadBlob(new Blob([content], { type: mimeType }), filename)
}

export type TableData = {
  headers: string[]
  rows: string[][]
}

function normalizeCellText(cell: Element): string {
  return (cell.textContent ?? '').replace(/\s+/gu, ' ').trim()
}

export function extractTableData(table: HTMLTableElement): TableData {
  const headerCells = Array.from(
    table.querySelectorAll('thead tr:first-child th, thead tr:first-child td'),
  )
  const bodyRows = Array.from(table.querySelectorAll('tbody tr'))

  if (headerCells.length > 0) {
    return {
      headers: headerCells.map(normalizeCellText),
      rows: bodyRows.map((row) =>
        Array.from(row.querySelectorAll('th, td')).map(normalizeCellText),
      ),
    }
  }

  const allRows = Array.from(table.querySelectorAll('tr')).map((row) =>
    Array.from(row.querySelectorAll('th, td')).map(normalizeCellText),
  )
  const [first, ...rest] = allRows
  return {
    headers: first ?? [],
    rows: rest,
  }
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/gu, '\\|').replace(/\r?\n/gu, '<br>')
}

export function formatTableAsMarkdown(data: TableData): string {
  const colCount = Math.max(data.headers.length, ...data.rows.map((row) => row.length))
  if (colCount === 0) return ''
  const pad = (row: readonly string[]) =>
    Array.from({ length: colCount }, (_, index) => escapeMarkdownCell(row[index] ?? ''))
  const headerLine = `| ${pad(data.headers).join(' | ')} |`
  const dividerLine = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`
  const bodyLines = data.rows.map((row) => `| ${pad(row).join(' | ')} |`)
  return [headerLine, dividerLine, ...bodyLines].join('\n')
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/u.test(value)) return `"${value.replace(/"/gu, '""')}"`
  return value
}

export function formatTableAsCsv(data: TableData, withBom = false): string {
  const allRows = data.headers.length ? [data.headers, ...data.rows] : data.rows
  const body = allRows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
  return withBom ? `\uFEFF${body}` : body
}

export function formatTableAsTsv(data: TableData): string {
  const allRows = data.headers.length ? [data.headers, ...data.rows] : data.rows
  return allRows
    .map((row) => row.map((cell) => cell.replace(/[\t\r\n]+/gu, ' ')).join('\t'))
    .join('\n')
}

const localMermaidFontStack =
  "'Inter', 'Ashore Han Sans UI', 'Source Han Sans CN', -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif"

/**
 * 清理 Mermaid 生成的 SVG：
 * - 移除外网字体 `@import url(...)` 声明，保证 Electron/离线环境零外网请求；
 * - 替换为主应用一致的本地中英文字体栈，并确保 SVG 根标签具备标准 xmlns。
 */
export function sanitizeMermaidSvg(rawSvg: string): string {
  let svg = rawSvg.replace(/@import\s+url\([^)]*\)\s*;?/giu, '')
  svg = svg.replace(
    /text\s*\{\s*font-family:[^}]*\}/gu,
    `text { font-family: ${localMermaidFontStack}; }`,
  )
  if (!/\bxmlns=/u.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  return svg
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function parseSvgDimensions(svg: string): { width: number; height: number } {
  const viewBox = /viewBox=["'][\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)["']/u.exec(svg)
  if (viewBox) {
    const width = Number.parseFloat(viewBox[1]!)
    const height = Number.parseFloat(viewBox[2]!)
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      return { width, height }
    }
  }
  const widthMatch = /\bwidth=["']([\d.]+)/u.exec(svg)
  const heightMatch = /\bheight=["']([\d.]+)/u.exec(svg)
  const width = widthMatch ? Number.parseFloat(widthMatch[1]!) : 800
  const height = heightMatch ? Number.parseFloat(heightMatch[1]!) : 450
  return {
    width: Number.isFinite(width) && width > 0 ? width : 800,
    height: Number.isFinite(height) && height > 0 ? height : 450,
  }
}

export async function svgToPngBlob(svg: string, backgroundColor: string): Promise<Blob> {
  const { width, height } = parseSvgDimensions(svg)
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建图像画布')

  const image = new Image()
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('无法载入图表图像'))
  })
  image.src = svgToDataUrl(svg)
  await loaded

  context.scale(scale, scale)
  context.fillStyle = backgroundColor
  context.fillRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('导出 PNG 失败'))
    }, 'image/png')
  })
}
