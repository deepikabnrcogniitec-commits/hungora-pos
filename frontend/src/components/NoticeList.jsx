import { Link } from 'react-router-dom';
import { Bike, Bell, ChefHat, CreditCard, KeyRound, PackageMinus, RotateCcw } from 'lucide-react';
import { useSend } from '../lib/data';
import { elapsed } from '../lib/format';
import { Empty } from './ui';

const ICON = { kitchen_ready: ChefHat, payment: CreditCard, refund: RotateCcw, low_stock: PackageMinus, online_order: Bike, password_reset: KeyRound };
export function NoticeList({ data, onPick, brief }) {
  const read = useSend({ refresh: ['notifications'] });
  if (!data?.items.length) return <Empty icon={Bell} title="Nothing new">Kitchen, payment and stock alerts appear here.</Empty>;
  return (
    <div className="notices">
      <div className="notices-head"><strong>Notifications</strong>{data.unread > 0 && <button type="button" onClick={() => read.mutate({ url: '/notifications/read', data: {} })}>Mark all read</button>}</div>
      <ul>
        {data.items.map((n) => {
          const Icon = ICON[n.type] || Bell;
          return (
            <li key={n._id} className={n.read ? '' : 'unread'}>
              <Link to={n.link || '/notifications'} onClick={() => { if (!n.read) read.mutate({ url: '/notifications/read', data: { ids: [n._id] } }); onPick?.(); }}>
                <Icon size={17} /><span><strong>{n.title}</strong>{n.body && <small>{n.body}</small>}</span><time>{elapsed(n.createdAt)}</time>
              </Link>
            </li>
          );
        })}
      </ul>
      {brief && <Link className="notices-all" to="/notifications" onClick={onPick}>See all notifications</Link>}
    </div>
  );
}
