import { DEFAULT_RANGES, MEALS, SLOTS } from './constants.mjs';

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

export function mealLabel(meal) {
  return MEALS.find(([id]) => id === meal)?.[1] ?? meal;
}

export function mealForTime(date = new Date()) {
  const hour = date.getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  return 'dinner';
}

export function createSessionGate() {
  let current = 0;
  return Object.freeze({
    begin() {
      current += 1;
      return current;
    },
    capture() {
      return current;
    },
    isCurrent(token) {
      return token === current;
    },
  });
}

export function mutationFeedback(action, outcome, detail = '请稍后重试') {
  const labels = action === 'delete'
    ? { done: '已删除', verb: '删除' }
    : { done: '已保存', verb: '保存' };
  if (outcome === 'success') return labels.done;
  if (outcome === 'refresh-error') {
    return `${labels.done}，但列表刷新失败，请重新打开页面`;
  }
  return `${labels.verb}失败：${detail || '请稍后重试'}`;
}

export function mergeRanges(ranges = {}) {
  const merged = Object.fromEntries(Object.entries(DEFAULT_RANGES).map(
    ([slot, range]) => [slot, { ...range }],
  ));
  const allowedSlots = new Set(SLOTS.map(([slot]) => slot));
  if (!ranges || typeof ranges !== 'object' || Array.isArray(ranges)) return merged;

  for (const [slot, range] of Object.entries(ranges)) {
    if (!allowedSlots.has(slot) || !range || typeof range !== 'object' || Array.isArray(range)) {
      continue;
    }
    const rawMax = range.max;
    if (typeof rawMax !== 'number' && typeof rawMax !== 'string') continue;
    if (typeof rawMax === 'string' && rawMax.trim() === '') continue;
    const max = Number(rawMax);
    if (!Number.isFinite(max)) continue;
    merged[slot] = { ...(merged[slot] ?? {}), max };
  }
  return merged;
}

export function renderGrid(dates, readings, ranges = {}) {
  const readingsByCell = new Map(readings.map((reading) => [
    `${reading.date}:${reading.slot}`,
    reading,
  ]));
  const activeRanges = mergeRanges(ranges);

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
      const state = isHigh ? ' 偏高' : '';
      return `<td><button class="${className}" type="button" data-date="${escapeHtml(date)}" data-slot="${escapeHtml(slot)}" data-id="${escapeHtml(reading?.id ?? '')}" aria-label="${escapeHtml(`${date} ${label}${reading ? ` ${numericValue.toFixed(1)}${state}` : ' 未记录'}`)}">${value}</button></td>`;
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

export function renderMealCard(meal, photoUrl = '') {
  const label = mealLabel(meal.meal);
  const eatenTime = String(meal.eatenAt ?? '').slice(11, 16) || '未填写';
  const photo = photoUrl
    ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(`${label}用餐照片`)}">`
    : '';

  return `<button class="meal-card" type="button" data-action="edit-meal" data-id="${escapeHtml(meal.id)}" data-date="${escapeHtml(meal.date)}" data-meal="${escapeHtml(meal.meal)}" aria-label="${escapeHtml(`编辑${label}用餐记录`)}">
    ${photo}
    <span class="meal-card-body">
      <span class="meal-card-heading"><strong>${escapeHtml(label)}</strong><time datetime="${escapeHtml(meal.eatenAt ?? '')}">${escapeHtml(eatenTime)}</time></span>
      <span class="meal-foods">${escapeHtml(meal.foods)}</span>
    </span>
  </button>`;
}

export function renderTodayMeals(today, meals, photoUrls = new Map()) {
  const mealsByType = new Map(
    meals.filter((meal) => meal.date === today).map((meal) => [meal.meal, meal]),
  );
  const photoFor = (meal) => (
    typeof photoUrls?.get === 'function' ? photoUrls.get(meal.id) : photoUrls?.[meal.id]
  ) ?? '';

  return `<div class="today-meals-grid">${MEALS.map(([mealId, label]) => {
    const meal = mealsByType.get(mealId);
    if (meal) return renderMealCard(meal, photoFor(meal));
    return `<button class="meal-empty" type="button" data-action="add-meal" data-date="${escapeHtml(today)}" data-meal="${escapeHtml(mealId)}" aria-label="记录${escapeHtml(label)}"><strong>${escapeHtml(label)}</strong><span>＋ 添加记录</span></button>`;
  }).join('')}</div>`;
}
