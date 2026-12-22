import { type BatchRow, batchSize, limits } from '../shared/messages'
import { type Policy, InspectionError } from '../shared/schema'
import { parseAddress } from './domain'
import { scanUrl } from './url'

export async function batch(
  input: string,
  policy: Policy,
  progress?: (done: number, total: number) => void,
): Promise<BatchRow[]> {
  if (input.length > limits.batch)
    throw new InspectionError(['The batch exceeds 1 MB.', '批量输入上限为 1 MB。'])
  const lines = input
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .map((value, index) => ({ value: value.trim(), line: index + 1 }))
    .filter((x) => x.value)
  if (!lines.length || lines.length > batchSize)
    throw new InspectionError([
      'Use 1–150 non-empty lines, one address per line.',
      '请输入 1 至 150 条网址，每行一条。',
    ])
  const seen = new Map<string, number>(),
    rows: BatchRow[] = []
  for (const { line, value } of lines) {
    const url = parseAddress(value, true)
    if (!url) rows.push({ line, invalid: true })
    else {
      const earlier = seen.get(url.href)
      if (earlier) rows.push({ line, duplicate: earlier })
      else {
        seen.set(url.href, line)
        rows.push({ line, report: await scanUrl(url, policy) })
      }
    }
    if (rows.length % 10 === 0 || lines.length === rows.length) progress?.(rows.length, lines.length)
  }
  return rows
}

function csvField(text: string) {
  const escaped = String(text)
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/"/g, '""')
  return '"' + (/^\s*[=+\-@]/.test(escaped) ? "'" : '') + escaped + '"'
}
export function batchCsv(rows: BatchRow[]) {
  const lines = [['line', 'result', 'duplicate_of', 'host', 'site', 'score', 'signals']]
  for (const { line, report: r, duplicate } of rows)
    lines.push([
      String(line),
      r?.band || (duplicate ? 'duplicate' : 'invalid'),
      duplicate ? String(duplicate) : '',
      r?.host || '',
      r?.address?.site || '',
      r ? String(r.score) : '',
      r?.findings.map((f) => f.id).join(' ') || '',
    ])
  return '\uFEFF' + lines.map((row) => row.map(csvField).join(',')).join('\r\n')
}
