import { CircleHelp, RotateCcw } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { aggregate, riskThreshold, type Report } from '../shared/schema'
import { useScope } from './context'
import { Badge, Modal } from './kit'

export function ScoreExperiment({ report, close }: { report: Report; close: () => void }) {
  const { t, prefs } = useScope()
  const [disabled, set] = useState<string[]>([])
  const included = report.findings.filter((f) => !disabled.includes(f.id))
  const { total, score, band } = aggregate(included)
  const threshold = riskThreshold(prefs)
  return (
    <Modal title={t('Explore the risk score', '风险分数试算')} close={close}>
      <div class="score-calc">
        <div class="score-test-head" aria-live="polite">
          <span>
            <small>{t('Original', '原始分数')}</small>
            <b>{report.score}</b>
          </span>
          <span>
            <small>{t('Selected', '选中合计')}</small>
            <b>{total}</b>
          </span>
          <span>
            <small>{t('After cap', '试算结果')}</small>
            <b>{score}</b>
          </span>
          <Badge band={band} />
        </div>
        <svg class="model-bar" viewBox="0 0 300 15" preserveAspectRatio="none" aria-hidden="true">
          <rect x="0" y="4" width="300" height="7" rx="3" fill="var(--line)" />
          <rect x="0" y="4" width={score * 3} height="7" rx="3" class={band} fill="var(--tone)" />
          <path d={'M' + threshold * 3 + ' 0v15'} stroke="var(--ink)" stroke-width="2" />
        </svg>
        <p class="muted">
          {score >= threshold
            ? t('Meets the page warning threshold', '达到网页预警阈值')
            : t('Below the page warning threshold', '低于网页预警阈值')}{' '}
          · {threshold}
        </p>
        <p class="fine-print">
          <CircleHelp size={14} />
          {t(
            'Toggle independent point contributions. The cap is 100. Reports and live settings stay unchanged.',
            '勾选证据观察分数变化，上限为 100。试算不会改变原始结果或防护规则。',
          )}
        </p>
      </div>
      <div class="score-choices">
        {report.findings.map((f) => (
          <label key={f.id}>
            <input
              type="checkbox"
              checked={!disabled.includes(f.id)}
              onChange={() =>
                set((old) => (old.includes(f.id) ? old.filter((x) => x !== f.id) : [...old, f.id]))
              }
            />
            <span>{t(...f.title)}</span>
            <code>+{f.points}</code>
          </label>
        ))}
      </div>
      <div class="modal-buttons">
        <button class="text-button" disabled={!disabled.length} onClick={() => set([])}>
          <RotateCcw size={15} />
          {t('Restore', '还原')}
        </button>
        <button class="primary" onClick={close}>
          {t('Done', '完成')}
        </button>
      </div>
    </Modal>
  )
}
