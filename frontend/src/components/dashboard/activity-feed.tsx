import { recentActivity } from '@/data/demo'

const initials = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')

const avatarTones = [
  'bg-indigo-100 text-indigo-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-700',
  'bg-sky-100 text-sky-700',
]

export function ActivityFeed() {
  return (
    <ul className="space-y-3.5">
      {recentActivity.map((item, index) => (
        <li key={item.id} className="flex items-start gap-3">
          <span
            className={`grid size-8 shrink-0 place-items-center rounded-full text-[10.5px] font-bold ${avatarTones[index % avatarTones.length]}`}
            aria-hidden="true"
          >
            {initials(item.actor)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] leading-snug text-slate-700">
              <span className="font-semibold text-slate-900">{item.actor}</span> {item.action}{' '}
              <span className="font-medium text-slate-900">{item.target}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{item.when}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
