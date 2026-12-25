import { useState } from 'react';
import { ActionIcon, Table, Tooltip } from '@mantine/core';
import { ChartColumn, Table2 } from 'lucide-react';
import { compact, number, price } from '../lib/format';

const nice = (max) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= max) || max || 1; };

/** Column chart for one measure over time. rows: [{ key, label, value, note, short }] */
export function Columns({ rows, title, height = 190, every = 1, last }) {
  const [table, setTable] = useState(false);
  const top = nice(Math.max(...rows.map((r) => r.value), 1));
  if (!rows.some((r) => r.value)) return <p className="muted">No sales in this period.</p>;
  const peak = rows.reduce((m, r) => (r.value > (m?.value || 0) ? r : m), null);
  return (
    <figure className="chart" aria-label={title}>
      <Tooltip label={table ? 'Show chart' : 'Show as table'}><ActionIcon className="chart-toggle" variant="subtle" color="gray" onClick={() => setTable(!table)} aria-label={table ? 'Show chart' : 'Show as table'}>{table ? <ChartColumn size={16} /> : <Table2 size={16} />}</ActionIcon></Tooltip>
      {table ? (
        <div className="chart-table"><Table><Table.Tbody>{rows.map((r) => <Table.Tr key={r.key}><Table.Td>{r.label}</Table.Td><Table.Td className="num">{price(r.value)}</Table.Td><Table.Td className="num">{r.note}</Table.Td></Table.Tr>)}</Table.Tbody></Table></div>
      ) : (
        <div className="cols" style={{ height }}>
          <div className="cols-axis" aria-hidden="true">{[top, top / 2, 0].map((v) => <span key={v}>{v ? compact(v) : '0'}</span>)}</div>
          <div className="cols-plot">
            {rows.map((r, i) => (
              <Tooltip key={r.key} openDelay={0} withArrow label={<span className="tip"><b>{price(r.value)}</b><br />{r.label}{r.note ? ` · ${r.note}` : ''}</span>}>
                <div className={`col ${last && i === rows.length - 1 ? 'is-last' : ''}`} tabIndex={0} role="img" aria-label={`${r.label}: ${price(r.value)}`}>
                  {peak === r && r.value > 0 && <em style={{ bottom: `${(r.value / top) * 100}%` }}>{compact(r.value)}</em>}
                  <i style={{ height: `${(r.value / top) * 100}%` }} />
                  <span>{i % every === 0 ? r.short : ''}</span>
                </div>
              </Tooltip>
            ))}
          </div>
        </div>
      )}
    </figure>
  );
}

const MIX = ['#0e5fa4', '#e0920a', '#1f9d6b', '#cd302b'];
/** Parts of a whole: one bar plus a labelled list, so colour is never the only key. */
export function Mix({ rows, empty }) {
  const sum = rows.reduce((s, r) => s + r.value, 0);
  if (!sum) return <p className="muted">{empty}</p>;
  return (
    <div className="mix">
      <div className="mix-bar" aria-hidden="true">{rows.map((r, i) => (r.value ? <i key={r.key} style={{ flex: r.value, background: MIX[i % 4] }} /> : null))}</div>
      <ul>{rows.map((r, i) => <li key={r.key}><i style={{ background: MIX[i % 4] }} /><span>{r.label}</span><small>{r.note}</small><b>{price(r.value)}</b><em>{number(Math.round((r.value / sum) * 100))}%</em></li>)}</ul>
    </div>
  );
}
