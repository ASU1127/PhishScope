import { batch } from './engine/batch'
import { parseAddress } from './engine/domain'
import { scanMail } from './engine/mail'
import { scanPage } from './engine/page'
import { scanQr } from './engine/qr'
import { scanUrl } from './engine/url'
import type { Job, ScanResult } from './shared/messages'
import { InspectionError } from './shared/schema'

async function run(job: Job): Promise<ScanResult> {
  if (job.mode === 'email') return scanMail(job.payload, job.policy)
  if (job.mode === 'qr' && typeof job.payload !== 'string') return scanQr(job.payload, job.policy)
  if (job.mode === 'batch')
    return batch(job.payload, job.policy, (done, total) => self.postMessage({ progress: { done, total } }))
  if (job.mode === 'link' && typeof job.payload === 'string') return scanUrl(job.payload, job.policy)
  if (job.mode === 'page') {
    const url = parseAddress(job.payload.url)
    if (url) return scanPage(url, job.payload.snapshot, job.policy)
  }
  throw new InspectionError(['Unsupported input.', '输入格式不受支持。'])
}
self.onmessage = async (event: MessageEvent<Job>) => {
  try {
    self.postMessage({ value: await run(event.data) })
  } catch (error) {
    self.postMessage({
      error:
        error instanceof InspectionError ? error.copy : ['Could not process this input.', '无法分析该输入。'],
    })
  }
}
