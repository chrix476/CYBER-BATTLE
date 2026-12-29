import { LockKeyhole, Trophy, Search, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';

type IconKey = 'lock' | 'trophy' | 'search' | 'inbox';

const ICONS = {
  lock: LockKeyhole,
  trophy: Trophy,
  search: Search,
  inbox: Inbox,
};

export function EmptyState({
  title,
  description,
  icon = 'lock',
  action,
}: {
  title: string;
  description: string;
  icon?: IconKey;
  action?: ReactNode;
}) {
  const Icon = ICONS[icon];
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={23} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div style={{ marginTop: 18 }}>{action}</div>}
    </div>
  );
}
