import { DEFAULT_RANGES, SLOTS } from './constants.mjs';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function recentDates(count, from = new Date()) {
  const dates = [];
  for (let offset = 0; offset < count; offset += 1) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() - offset);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    dates.push(`${year}-${month}-${day}`);
  }
  return dates;
}

export function slotLabel(slot) {
  return SLOTS.find(([id]) => id === slot)?.[1] ?? slot;
}

export function renderGrid(dates, readings, ranges = {}) {
  const readingsByCell = new Map(readings.map((reading) => [
    `${reading.date}:${reading.slot}`,
    reading,
  ]));
  const activeRanges = { ...DEFAULT_RANGES, ...ranges };

  const header = SLOTS.map(([, label]) => `<th scope="col">${escapeHtml(label)}</th>`).join('');
  const rows = dates.map((date) => {
    const cells = SLOTS.map(([slot, label]) => {
      const reading = readingsByCell.get(`${date}:${slot}`);
      const range = activeRanges[slot];
      const numericValue = Number(reading?.value);
      const isHigh = reading && Number.isFinite(numericValue)
        && Number.isFinite(Number(range?.max)) && numericValue > Number(range.max);
      const className = `glucose-cell${isHigh ? ' is-high' : ''}`;
      const value = reading
        ? `<span class="cell-value">${escapeHtml(numericValue.toFixed(1))}</span>`
        : '';
      return `<td><button class="${className}" type="button" data-date="${escapeHtml(date)}" data-slot="${escapeHtml(slot)}" data-id="${escapeHtml(reading?.id ?? '')}" aria-label="${escapeHtml(`${date} ${label}${reading ? ` ${numericValue.toFixed(1)}` : ' 未记录'}`)}">${value}</button></td>`;
    }).join('');
    return `<tr><th class="date-column" scope="row">${escapeHtml(date)}</th>${cells}</tr>`;
  }).join('');

  return `<div class="grid-scroll" tabindex="0" aria-label="近 30 天血糖记录表"><table><thead><tr><th class="date-column" scope="col">日期</th>${header}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function renderFilledCellDetail(reading) {
  return `
    <div class="detail-card">
      <p class="detail-kicker">${escapeHtml(reading.date)} · ${escapeHtml(slotLabel(reading.slot))}</p>
      <p class="detail-value">${escapeHtml(Number(reading.value).toFixed(1))}<small> mmol/L</small></p>
      <dl>
        <div><dt>测量时间</dt><dd>${escapeHtml(reading.measuredAt || '未填写')}</dd></div>
        <div><dt>备注</dt><dd>${escapeHtml(reading.note || '无')}</dd></div>
      </dl>
      <div class="detail-actions">
        <button type="button" data-action="edit">编辑</button>
        <button class="danger-button" type="button" data-action="delete">删除</button>
      </div>
    </div>`;
}
