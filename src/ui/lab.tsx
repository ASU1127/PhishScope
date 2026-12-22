import {
  ArrowUpRight,
  CircleAlert,
  Database,
  FlaskConical,
  Info,
  LockKeyhole,
  RotateCcw,
} from 'lucide-preact'
import { useState } from 'preact/hooks'
import metrics from '../models/evaluation.json'
import { useScope } from './context'
import { Facts, Heading, Section } from './kit'

type Counts = typeof metrics.holdout
const pct = (x: number) => (Number.isFinite(x) ? (x * 100).toFixed(1) + '%' : '—')
const number = (n: number) => n.toLocaleString('en-US')
export function ratios(row: Counts) {
  const { tp, fp, tn, fn } = row
  return {
    precision: tp / (tp + fp),
    recall: tp / (tp + fn),
    error: fp / (fp + tn),
    f1: (2 * tp) / (2 * tp + fp + fn),
  }
}
function Stats({ data }: { data: Counts }) {
  const { t } = useScope()
  const r = ratios(data)
  const stats = [
    [
      t('Precision', '精确率'),
      r.precision,
      t('Of flagged URLs, how many are phishing?', '被判钓鱼的样本中，实际钓鱼的比例。'),
    ],
    [
      t('Recall', '召回率'),
      r.recall,
      t('What share of phishing was found?', '实际钓鱼样本中成功检出的比例。'),
    ],
    [
      t('False positive rate', '误报率'),
      r.error,
      t('What share of legitimate URLs were flagged?', '正常样本被误判为钓鱼的比例。'),
    ],
    ['F1', r.f1, t('Harmonic mean of precision and recall', '精确率和召回率的调和平均值。')],
  ] as const
  return (
    <div class="stat-strip lab-stats">
      {stats.map(([title, value, hint]) => (
        <div key={title} title={hint}>
          <span>{title}</span>
          <b>{pct(value)}</b>
        </div>
      ))}
    </div>
  )
}
function Matrix({ data }: { data: Counts }) {
  const { t } = useScope()
  const { tp, fp, tn, fn } = data
  return (
    <table class="matrix">
      <thead>
        <tr>
          <th>{t('Actual ↓', '实际 ↓')}</th>
          <th>{t('Flagged', '判为钓鱼')}</th>
          <th>{t('Passed', '判为正常')}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th>{t('Phishing', '钓鱼')}</th>
          <td class="tp">
            <span>TP · {t('Detected', '检出')}</span>
            <b>{number(tp)}</b>
          </td>
          <td class="fn">
            <span>FN · {t('Missed', '漏报')}</span>
            <b>{number(fn)}</b>
          </td>
        </tr>
        <tr>
          <th>{t('Legitimate', '正常')}</th>
          <td class="fp">
            <span>FP · {t('False alarm', '误报')}</span>
            <b>{number(fp)}</b>
          </td>
          <td class="tn">
            <span>TN · {t('Correct', '正确')}</span>
            <b>{number(tn)}</b>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
function ThresholdChart({ row }: { row: (typeof metrics.validation)[number] }) {
  const { t } = useScope()
  const X = (n: number) => 40 + n * 415
  const Y = (n: number) => 161 - 141 * n
  const line = (prop: 'error' | 'recall') =>
    metrics.validation.map((d) => X(d.threshold) + ',' + Y(ratios(d)[prop])).join(' ')
  return (
    <div class="curve">
      <svg
        viewBox="0 0 475 195"
        role="img"
        aria-label={t('Recall and false positive rate by threshold', '不同阈值下的召回率与误报率')}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line x1={40} x2={455} y1={Y(v)} y2={Y(v)} stroke="var(--line)" stroke-dasharray="4 4" />
            <text x="33" y={Y(v) + 4} text-anchor="end">
              {v * 100}%
            </text>
            <text x={X(v)} y="183" text-anchor="middle">
              {v.toFixed(2)}
            </text>
          </g>
        ))}
        <polyline
          fill="none"
          points={line('recall')}
          stroke="var(--accent)"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="3"
        />
        <polyline
          fill="none"
          points={line('error')}
          stroke="var(--red)"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="3"
        />
        <line
          x1={X(row.threshold)}
          x2={X(row.threshold)}
          y1={15}
          y2={161}
          stroke="var(--dim)"
          stroke-width="1.4"
          stroke-dasharray="3 4"
        />
        {(['recall', 'error'] as const).map((key) => (
          <circle
            key={key}
            cx={X(row.threshold)}
            cy={Y(ratios(row)[key])}
            r="5"
            fill={key === 'recall' ? 'var(--accent)' : 'var(--red)'}
            stroke="var(--card)"
            stroke-width="2"
          />
        ))}
      </svg>
      <div class="chart-legend">
        <span>{t('Recall', '召回率')}</span>
        <span>{t('False positive rate', '误报率')}</span>
      </div>
    </div>
  )
}
export function Lab() {
  const { t } = useScope()
  const shipping = Math.round(metrics.threshold * 100)
  const [value, slide] = useState(shipping)
  const [split, splitBy] = useState<'holdout' | 'root' | 'path'>('holdout')
  const row = metrics.validation[value - 1]
  const test = metrics[split]
  const count = test.tp + test.tn + test.fp + test.fn
  return (
    <>
      <Heading
        title={t('Model evaluation', '模型评估')}
        description={t(
          'A local domain classifier evaluated separately from the extension’s combined score.',
          '单独评估本地域名分类器，结果不代表插件综合检测准确率。',
        )}
      />
      <section class="panel lab-top">
        <div class="section-title">
          <h2>
            <FlaskConical size={19} />
            {t('What happens when the threshold changes?', '调整阈值会发生什么？')}
          </h2>
          <span class="tag demo">
            {t('Validation', '验证集')} · {number(metrics.dev)}
          </span>
        </div>
        <div class="slider-row">
          <div>
            <label for="threshold">{t('Threshold', '分类阈值')}</label>
            <output for="threshold">{row.threshold.toFixed(2)}</output>
          </div>
          <input
            id="threshold"
            type="range"
            min="1"
            max="99"
            step="1"
            value={value}
            aria-valuetext={row.threshold.toFixed(2)}
            onInput={(e) => slide(Number(e.currentTarget.value))}
          />
          <button class="text-button" onClick={() => slide(shipping)}>
            <RotateCcw size={15} />
            {t('Reset', '重置')}
          </button>
        </div>
        <Stats data={row} />
        <div class="lab-compare">
          <ThresholdChart row={row} />
          <Matrix data={row} />
        </div>
        <p class="note">
          <Info size={16} />
          {t(
            'At this setting, ' +
              number(row.fn) +
              ' phishing samples are missed and ' +
              number(row.fp) +
              ' legitimate samples are flagged. This exercise does not change protection settings.',
            '当前阈值下漏掉 ' +
              number(row.fn) +
              ' 条钓鱼样本，误报 ' +
              number(row.fp) +
              ' 条正常样本。实验滑块不会改变插件防护策略。',
          )}
        </p>
      </section>
      <div class="grid-equal lab-lower">
        <Section
          icon={LockKeyhole}
          title={t('Held-out test', '独立测试集')}
          extra={
            <span class="tag neutral">
              {t('Fixed', '固定阈值')} {metrics.threshold.toFixed(2)}
            </span>
          }
        >
          <div class="segments">
            {(['holdout', 'root', 'path'] as const).map((key) => (
              <button
                key={key}
                class={key === split ? 'current' : ''}
                aria-pressed={key === split}
                onClick={() => splitBy(key)}
              >
                {key === 'holdout'
                  ? t('All', '全部')
                  : key === 'root'
                    ? t('Root only', '根路径')
                    : t('Path / query', '路径或参数')}
              </button>
            ))}
          </div>
          <Stats data={test} />
          <Matrix data={test} />
          <p class="fine-print">
            {number(count)} {t('URLs', '条网址')} ·{' '}
            {t('Locked after the validation threshold was selected.', '在验证集确定阈值后进行评估。')}
          </p>
          <p class="note warning">
            <CircleAlert size={15} />
            {t(
              'All held-out URLs with a path or query are phishing in this dataset. There are no negatives for that slice, so its false positive rate is undefined. Real traffic may differ.',
              '这批测试样本里，带非根路径或参数的网址全部标为钓鱼。该子集没有正常样本，无法计算误报率。真实流量分布可能不同。',
            )}
          </p>
        </Section>
        <Section icon={Database} title={t('How the model was built', '模型与数据划分')}>
          <p class="muted">
            {t(
              '68 gradient-boosted trees use 19 features of the registrable site. Subdomains, protocol, paths and page content stay out of this model. It contributes at most 17 points.',
              '68 棵梯度提升树使用 19 个站点域名特征。子域、协议、路径和页面内容不参与模型训练。模型最多贡献 17 分。',
            )}
          </p>
          <details class="training-note">
            <summary>{t('How spelling patterns are learned', '域名拼写模式如何学习')}</summary>
            <p class="muted">
              {t(
                'Character trigrams use five disjoint folds of training sites. Each training row draws statistics only from the other four folds. Several URLs with the same site and label together receive one training vote.',
                '将训练站点分成互斥的五组，每组只使用另外四组估计连续三个字符的分布。相同站点、相同标签的多条网址合计按一个样本加权。',
              )}
            </p>
          </details>
          <Facts
            data={[
              [t('Source rows', '原始样本'), number(metrics.input)],
              [
                t('Invalid / duplicates / conflicts', '无效 / 重复 / 冲突'),
                [metrics.invalid, metrics.duplicates, metrics.conflicts].map(number).join(' / '),
              ],
              [t('Training', '训练集'), number(metrics.train)],
              [t('Validation', '验证集'), number(metrics.dev)],
              [t('Test', '测试集'), number(metrics.test)],
              [t('Training fingerprints', '训练集钓鱼指纹'), number(metrics.known)],
            ]}
          />
          <p class="muted">
            {t(
              'Canonical addresses were deduplicated and grouped by site. No site occurs in two partitions. The threshold maximizes validation recall under a 4% validation false positive ceiling.',
              '网址规范化去重后，按站点分组，三个集合之间站点互斥。在验证集误报率不超过 4% 的候选阈值里选择召回率最高者。',
            )}
          </p>
          <p class="fine-print">
            {t(
              'Derived from PhiUSIIL, Prasad & Chandra (2024). CC BY 4.0.',
              '来源为 Prasad 与 Chandra（2024）的 PhiUSIIL 数据集，按 CC BY 4.0 许可加工。',
            )}
          </p>
          <a
            class="text-button"
            href="https://archive.ics.uci.edu/dataset/967/phiusil-phishing-url-dataset"
            target="_blank"
            rel="noopener noreferrer"
          >
            UCI · PhiUSIIL <ArrowUpRight size={15} />
          </a>
        </Section>
      </div>
    </>
  )
}
