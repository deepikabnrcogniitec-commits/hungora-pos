import { useState } from 'react';
import { SegmentedControl } from '@mantine/core';
import { NoticeList } from '../components/NoticeList';
import { Loaded, PageHead, Pager, Panel } from '../components/ui';
import { useGet } from '../lib/data';

export default function Notices() {
  const [page, setPage] = useState(1);
  const [show, setShow] = useState('all');
  const q = useGet('/notifications', { page, limit: 30, unread: show === 'unread' || undefined });
  return <><PageHead title="Notifications"><SegmentedControl value={show} onChange={(v) => { setShow(v); setPage(1); }} data={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} /></PageHead><Panel flush><Loaded query={q}>{(d) => <><NoticeList data={d} /><Pager data={d} page={page} onPage={setPage} what="notification" /></>}</Loaded></Panel></>;
}
