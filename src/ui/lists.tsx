import { CheckCircle2, ChevronRight, CircleDot, Flag, Pin, type LucideIcon } from 'lucide-preact'
import type { Disposition, RecordItem } from '../shared/schema'
import { useScope, type T } from './context'
import { Badge, channelIcons, channelName, dateText } from './kit'

export const statusIcons: Record<Disposition, LucideIcon> = {
  open: CircleDot,
  verified: CheckCircle2,
  reported: Flag,
}
export const statusText = (key: Disposition, t: T) =>
  ({ open: t('Open', '待核实'), verified: t('Reviewed', '已核实'), reported: t('Flagged', '已标记') })[key]
export function RecordList({
  list,
  detailed = false,
  onOpen,
}: {
  list: RecordItem[]
  detailed?: boolean
  onOpen?: (item: RecordItem) => void
}) {
  const { t, zh, navigate } = useScope()
  return (
    <div class="records">
      {list.map((item) => {
        const r = item.report
        const Icon = channelIcons[r.channel],
          Status = statusIcons[item.status]
        return (
          <button
            class="record"
            key={item.id}
            onClick={() => (onOpen ? onOpen(item) : navigate('r/' + item.id))}
          >
            <span class={'box-icon ' + r.channel}>
              <Icon size={19} />
            </span>
            <span class="record-name">
              <strong>{r.host || t('Message body', '邮件正文')}</strong>
              <small>
                {channelName(r.channel, t)}
                {r.demo ? ' · ' + t('Simulation', '模拟') : ''}
                {item.pinned && <Pin size={12} />}
              </small>
            </span>
            {detailed && (
              <span class="record-state">
                <Status size={13} />
                {statusText(item.status, t)}
              </span>
            )}
            <span class="record-risk">
              <Badge band={r.band} score={r.score} />
            </span>
            <time>{dateText(r.time, zh, detailed)}</time>
            <ChevronRight class="chev" size={17} />
          </button>
        )
      })}
    </div>
  )
}
