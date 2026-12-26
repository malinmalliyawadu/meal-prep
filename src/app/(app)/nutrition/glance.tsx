import type { CSSProperties } from 'react';
import { BAR_END, barOf } from '@/domain/gaps';
import { showAmount, showPercent } from '@/lib/nutrition-text';
import type { AverageDay } from '@/services/average-day';

type Row = AverageDay['gaps'][number];
/** Links a bar to its details further down the page. */
export const detailId = (key: Row['key']) => `nutrient-${key}`;
const along = (percent: number) => `${(percent / BAR_END) * 100}%`;

function Bars({ rows, day }: { rows: Row[]; day: AverageDay }) {
  return (
    <ul className="bars" style={{ '--goal': along(100) } as CSSProperties}>
      {rows.map((row) => {
        const { food, supplements, cut, need, state } = barOf(row, day.basis);
        const amounts = `${showAmount(row.total, row.unit)} of ${showAmount(row.goal, row.unit)}`;
        return (
          <li key={row.key}>
            <a href={`#${detailId(row.key)}`} title={`${row.label}: ${amounts}`}>
              <span>{row.label}</span>
              <span className={`bar ${state}`} aria-hidden>
                {food > 0 && <i style={{ width: along(food) }} />}
                {supplements > 0 && <i className="from-supplements" style={{ width: along(supplements) }} />}
                {cut && <b />}
                {need !== null && <u style={{ left: along(need) }} />}
              </span>
              <span className="bar-percent">{showPercent(row.percent)}<span className="visually-hidden">, {amounts}{state === 'short' && day.basis === 'day' && ', likely low'}{state === 'yours' && ', below your own target'}{state === 'over' && ', more than suggested'}</span></span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Every nutrient with enough data, as a bar against its target. */
export function Glance({ day }: { day: AverageDay }) {
  const daily = day.basis === 'day';
  const rows = day.gaps.filter(({ status }) => status !== 'not_enough_data');
  const aims = rows.filter(({ most }) => !most);
  const limits = rows.filter(({ most }) => most);
  if (!rows.length) return null;
  const bars = rows.map((row) => barOf(row, day.basis));
  const met = aims.filter((row) => barOf(row, day.basis).state === 'met').length;
  return (
    <section className="nutrition">
      <h2>At a glance</h2>
      {aims.length > 0 && <p className="glance-count"><strong>{met} of {aims.length}</strong> {daily ? 'nutrients are on track' : 'nutrients reach one meal’s share'}</p>}
      <ul className="bar-key" aria-hidden>
        {bars.some(({ state }) => state === 'met') && <li><i className="bar met"><i /></i>{daily ? 'On track' : 'Reaches it'}</li>}
        {bars.some(({ state }) => state === 'short') && <li><i className="bar short"><i /></i>{daily ? 'Likely low' : 'Under it'}</li>}
        {bars.some(({ state }) => state === 'yours') && <li><i className="bar yours"><i /></i>Below your own target</li>}
        {bars.some(({ state }) => state === 'over') && <li><i className="bar over"><i /></i>Over the line</li>}
        {bars.some(({ supplements }) => supplements > 0) && <li><i className="bar met"><i className="from-supplements" /></i>From supplements</li>}
        <li><i className="key-goal" />{daily ? 'Your target' : 'One meal’s share'}</li>
        {bars.some(({ need }) => need !== null) && <li><i className="key-need" />Average need</li>}
      </ul>
      {aims.length > 0 && <Bars rows={aims} day={day} />}
      {limits.length > 0 && <><h3>Stay under the line</h3><Bars rows={limits} day={day} /></>}
      <p className="muted">{bars.some(({ cut }) => cut) && `Bars with a gap near the end go past ${BAR_END}%. `}Choose a nutrient for its details.</p>
    </section>
  );
}
