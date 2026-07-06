import {
  AFTER_TO_MEAL,
  DEFAULT_RANGES,
  MEAL_HISTORY_LIMIT,
  MEALS,
  SLOTS,
} from './constants.mjs';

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

const GRID_SLOT_LABELS = Object.freeze({
  fasting: '空腹',
  breakfast_before: '早前',
  breakfast_after: '早后',
  lunch_before: '午前',
  lunch_after: '午后',
  dinner_before: '晚前',
  dinner_after: '晚后',
  bedtime: '睡前',
});

function compactGridDate(value) {
  const match = String(value).match(/^\d{4}-(\d{2})-(\d{2})$/);
  return match ? `${Number(match[1])}/${match[2]}` : value;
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

function localDateTimeValue(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '0'] = match;
  const parts = [year, month, day, hour, minute, second].map(Number);
  const timestamp = Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]);
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== parts[0]
    || date.getUTCMonth() !== parts[1] - 1
    || date.getUTCDate() !== parts[2]
    || date.getUTCHours() !== parts[3]
    || date.getUTCMinutes() !== parts[4]
    || date.getUTCSeconds() !== parts[5]) return null;
  return { timestamp, hour: parts[3], minute: parts[4] };
}

export function minutesBetween(eatenAt, measuredAt) {
  const start = localDateTimeValue(eatenAt);
  const end = localDateTimeValue(measuredAt);
  if (!start || !end) return null;
  const minutes = Math.round((end.timestamp - start.timestamp) / 60_000);
  return minutes >= 0 && minutes <= 24 * 60 ? minutes : null;
}

function timeLabel(value) {
  const date = localDateTimeValue(value);
  if (!date) return '未填写';
  return `${String(date.hour).padStart(2, '0')}:${String(date.minute).padStart(2, '0')}`;
}

function durationLabel(minutes) {
  if (minutes === null) return '';
  const hours = Math.floor(minutes / 60);
  const rest = String(minutes % 60).padStart(2, '0');
  return `${hours ? `${hours}小时` : ''}${rest}分`;
}

function fixed(value, digits) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : '—';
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
    const next = {};
    for (const boundary of ['min', 'max']) {
      const raw = range[boundary];
      if (typeof raw !== 'number' && typeof raw !== 'string') continue;
      if (typeof raw === 'string' && raw.trim() === '') continue;
      const value = Number(raw);
      if (Number.isFinite(value)) next[boundary] = value;
    }
    merged[slot] = next;
  }
  return merged;
}

const RANGE_NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;

export function normalizeRangeSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('范围设置必须是对象');
  }
  const allowedSlots = new Set(SLOTS.map(([slot]) => slot));
  const result = {};
  for (const [slot, range] of Object.entries(input)) {
    if (!allowedSlots.has(slot) || !range || typeof range !== 'object' || Array.isArray(range)) {
      throw new Error('范围时段不正确');
    }
    const normalized = {};
    for (const boundary of ['min', 'max']) {
      const raw = range[boundary];
      if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) continue;
      if ((typeof raw !== 'number' && typeof raw !== 'string')
        || (typeof raw === 'string' && !RANGE_NUMBER.test(raw.trim()))) {
        throw new Error('范围数值不正确');
      }
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error('范围数值必须是有限数字');
      normalized[boundary] = value;
    }
    if (Number.isFinite(normalized.min) && Number.isFinite(normalized.max)
      && normalized.min > normalized.max) {
      throw new Error(`${slot} 的最小值不能大于最大值`);
    }
    result[slot] = normalized;
  }
  return result;
}

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function renderTrend(readings, { slot, days, endDate }) {
  if (!SLOTS.some(([id]) => id === slot)) throw new Error('趋势时段不正确');
  if (![7, 30].includes(days)) throw new Error('趋势天数仅支持 7 或 30 天');
  if (!isRealDate(endDate)) throw new Error('趋势结束日期不正确');

  const end = new Date(`${endDate}T00:00:00.000Z`);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const startDate = start.toISOString().slice(0, 10);
  const points = readings
    .filter((reading) => reading?.slot === slot
      && isRealDate(reading.date)
      && reading.date >= startDate
      && reading.date <= endDate
      && Number.isFinite(Number(reading.value)))
    .map((reading) => ({ date: reading.date, value: Number(reading.value) }))
    .sort((left, right) => left.date.localeCompare(right.date));
  const title = `${slotLabel(slot)}近 ${days} 天趋势`;

  if (points.length === 0) {
    return `<div class="trend-empty" role="status"><strong>${escapeHtml(title)}</strong><p>暂无该时段的趋势数据</p></div>`;
  }

  const values = points.map(({ value }) => value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spread = high - low;
  const xAt = (index) => (points.length === 1 ? 200 : 28 + (index * 344) / (points.length - 1));
  const yAt = (value) => (spread === 0 ? 104 : 188 - ((value - low) / spread) * 152);
  const coordinates = points.map(({ value }, index) => `${xAt(index).toFixed(1)},${yAt(value).toFixed(1)}`);
  const line = points.length > 1
    ? `<polyline class="trend-line" points="${coordinates.join(' ')}" fill="none" />`
    : '';
  const circles = points.map(({ date, value }, index) => `<circle class="trend-point" cx="${xAt(index).toFixed(1)}" cy="${yAt(value).toFixed(1)}" r="5"><title>${escapeHtml(`${date}：${value} mmol/L`)}</title></circle>`).join('');
  const summary = points.map(({ date, value }) => `<li>${escapeHtml(`${date}：${value} mmol/L`)}</li>`).join('');

  return `<figure class="trend-chart">
    <svg viewBox="0 0 400 220" role="img" aria-labelledby="trend-title trend-description" preserveAspectRatio="xMidYMid meet">
      <title id="trend-title">${escapeHtml(title)}</title>
      <desc id="trend-description">${escapeHtml(points.map(({ date, value }) => `${date}：${value} mmol/L`).join('；'))}</desc>
      <line class="trend-axis" x1="28" y1="188" x2="372" y2="188" />
      ${line}${circles}
      <text x="28" y="210">${escapeHtml(points[0].date)}</text>
      <text x="372" y="210" text-anchor="end">${escapeHtml(points.at(-1).date)}</text>
    </svg>
    <figcaption><strong>${escapeHtml(title)}</strong><ul class="sr-only">${summary}</ul></figcaption>
  </figure>`;
}

export function renderGrid(dates, readings, ranges = {}) {
  const readingsByCell = new Map(readings.map((reading) => [
    `${reading.date}:${reading.slot}`,
    reading,
  ]));
  const activeRanges = mergeRanges(ranges);

  const header = SLOTS.map(([slot]) => (
    `<th scope="col">${escapeHtml(GRID_SLOT_LABELS[slot])}</th>`
  )).join('');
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
    return `<tr><th class="date-column" scope="row">${escapeHtml(compactGridDate(date))}</th>${cells}</tr>`;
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

export function renderInsight(insight, options = {}) {
  const {
    reading,
    meal,
    delta,
    history: insightHistory = [],
    historyAverage,
    associations = [],
  } = insight;
  const activeSlotLabel = options.slotLabel ?? slotLabel(reading.slot);
  const mealType = meal?.meal ?? AFTER_TO_MEAL[reading.slot];
  const activeMealLabel = mealLabel(mealType);
  const value = fixed(reading.value, 1);
  const interval = meal ? durationLabel(minutesBetween(meal.eatenAt, reading.measuredAt)) : '';
  const measuredTime = timeLabel(reading.measuredAt);
  const rangeMax = Number(DEFAULT_RANGES[reading.slot]?.max);
  const inferredHigh = Number.isFinite(Number(reading.value))
    && Number.isFinite(rangeMax)
    && Number(reading.value) > rangeMax;
  const isHigh = options.isHigh ?? inferredHigh;
  const statusLabel = isHigh ? '偏高' : '已记录';
  const photo = meal && options.photoUrl
    ? `<img class="insight-meal-photo" src="${escapeHtml(options.photoUrl)}" alt="${escapeHtml(`${activeMealLabel}用餐照片`)}">`
    : '';
  const mealBody = meal
    ? `${photo}<div class="insight-meal-copy"><p class="insight-foods">${escapeHtml(meal.foods)}</p>${interval ? `<p class="insight-interval">距用餐 ${escapeHtml(interval)} <small>按录入时间计算</small></p>` : ''}</div>`
    : '<p class="insight-empty">尚未记录这餐吃了什么</p>';
  const mealAction = meal ? `编辑${activeMealLabel}` : `记录${activeMealLabel}`;
  const deltaValue = Number(delta);
  const beforeValue = Number(reading.value) - deltaValue;
  const comparison = delta !== null && Number.isFinite(deltaValue) && Number.isFinite(beforeValue)
    ? `<div class="insight-change-values"><span>${escapeHtml(fixed(beforeValue, 1))}</span><span aria-hidden="true">→</span><span>${escapeHtml(value)}</span><strong>变化 ${escapeHtml(`${deltaValue >= 0 ? '+' : ''}${fixed(deltaValue, 1)}`)}</strong></div>`
    : '<p class="insight-empty">未记录餐前值</p>';
  const history = Array.isArray(insightHistory)
    ? insightHistory.slice(0, MEAL_HISTORY_LIMIT)
    : [];
  const historySummary = history.length > 0 && Number.isFinite(Number(historyAverage))
    ? `<p class="insight-history-summary">此前同一时段平均 ${escapeHtml(fixed(historyAverage, 2))} mmol/L（n=${escapeHtml(history.length)}）</p>`
    : '';
  const historyList = history.length > 0
    ? `<ul class="insight-history-list" aria-label="此前同一时段最近历史">${history.map((item) => {
        const historyValue = fixed(item.value, 1);
        const foods = typeof item.meal?.foods === 'string' && item.meal.foods.trim()
          ? item.meal.foods
          : '未记录餐食';
        return `<li class="insight-history-item">
          <time datetime="${escapeHtml(item.date)}">${escapeHtml(item.date)}</time>
          <span aria-label="${escapeHtml(`餐后值 ${historyValue} mmol/L`)}">${escapeHtml(historyValue)} mmol/L</span>
          <span class="insight-history-foods">${escapeHtml(foods)}</span>
        </li>`;
      }).join('')}</ul>`
    : '<p class="insight-empty">此前没有同一时段记录</p>';
  const associationCards = associations.length
    ? associations.map((association) => `<li class="insight-comparison-card">
        <div><strong>${escapeHtml(association.food)}</strong></div>
        <p>包含时平均 ${escapeHtml(fixed(association.withAverage, 2))} mmol/L（n=${escapeHtml(association.count)}）</p>
        <p>${association.withoutAverage === null ? '不包含时：暂无对照' : `不包含时平均 ${escapeHtml(fixed(association.withoutAverage, 2))} mmol/L（n=${escapeHtml(association.withoutCount)}）`}</p>
      </li>`).join('')
    : '<li class="insight-empty">记录更多餐食后再比较</li>';

  return `
    <div class="detail-card insight-detail">
      <p class="detail-kicker">${escapeHtml(reading.date)} · ${escapeHtml(activeSlotLabel)}</p>
      <div class="insight-reading-heading">
        <p class="detail-value" aria-label="${escapeHtml(`${activeSlotLabel}血糖 ${value} mmol/L，${statusLabel}`)}">${escapeHtml(value)}<small> mmol/L</small></p>
        <span class="reading-status${isHigh ? ' is-high' : ''}" aria-label="状态：${escapeHtml(statusLabel)}">${escapeHtml(statusLabel)}</span>
      </div>
      <dl class="insight-meta">
        <div><dt>实际测量</dt><dd>${escapeHtml(measuredTime)}</dd></div>
        <div><dt>备注</dt><dd>${escapeHtml(reading.note || '无')}</dd></div>
      </dl>
      <section class="insight-change-card" aria-label="餐前餐后变化">
        <p class="insight-section-label">餐前 → 餐后</p>
        ${comparison}
      </section>
      <section class="insight-meal-card">
        <div class="insight-section-heading"><h3>这餐吃了什么</h3><span>${escapeHtml(activeMealLabel)}</span></div>
        ${mealBody}
        <button class="secondary-button insight-meal-action" type="button" data-action="edit-meal" data-id="${escapeHtml(meal?.id ?? '')}" data-date="${escapeHtml(reading.date)}" data-meal="${escapeHtml(mealType)}">${escapeHtml(mealAction)}</button>
      </section>
      <section class="insight-history-card" aria-labelledby="insight-history-title">
        <div class="insight-section-heading"><h3 id="insight-history-title">最近历史</h3></div>
        ${historySummary}
        ${historyList}
      </section>
      <section class="insight-associations" aria-labelledby="association-title">
        <div class="insight-section-heading"><h3 id="association-title">可能相关</h3></div>
        <ul>${associationCards}</ul>
        <p class="insight-caution">仅表示你的历史记录中同时出现，不代表医学结论</p>
      </section>
      <div class="detail-actions">
        <button type="button" data-action="edit">编辑血糖</button>
        <button class="danger-button" type="button" data-action="delete">删除血糖</button>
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
