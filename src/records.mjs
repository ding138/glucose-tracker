import { MEAL_IDS, SLOT_IDS } from './constants.mjs';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_STRING = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;
const now = () => new Date().toISOString();

function isValidDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function glucoseValue(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && NUMERIC_STRING.test(value)) return Number(value);
  return Number.NaN;
}

export function isValidLocalDateTime(value, expectedDate) {
  if (typeof value !== 'string') return false;
  const match = value.match(LOCAL_DATETIME);
  if (!match) return false;
  const [, year, month, day, hour, minute, second = '0'] = match;
  const parts = [year, month, day, hour, minute, second].map(Number);
  const parsed = new Date(Date.UTC(
    parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5],
  ));
  if (parsed.getUTCFullYear() !== parts[0]
    || parsed.getUTCMonth() !== parts[1] - 1
    || parsed.getUTCDate() !== parts[2]
    || parsed.getUTCHours() !== parts[3]
    || parsed.getUTCMinutes() !== parts[4]
    || parsed.getUTCSeconds() !== parts[5]) return false;
  return expectedDate === undefined || value.slice(0, 10) === expectedDate;
}

function normalizedEventTime(value, date, label) {
  const normalized = value === undefined || value === null || value === ''
    ? `${date}T12:00`
    : value;
  if (!isValidLocalDateTime(normalized, date)) {
    throw new Error(`${label}格式不正确或与记录日期不一致`);
  }
  return normalized;
}

export const recordKey = (item) => `${item.date}:${item.slot ?? item.meal}`;

export function normalizeGlucose(input) {
  const value = glucoseValue(input.value);

  if (!isValidDate(input.date)) throw new Error('日期格式不正确');
  if (typeof input.slot !== 'string' || SLOT_IDS[input.slot] !== true) {
    throw new Error('血糖时段不正确');
  }
  if (!Number.isFinite(value) || value <= 0 || value > 50) {
    throw new Error('请输入有效血糖值');
  }

  return {
    id: input.id ?? crypto.randomUUID(),
    date: input.date,
    slot: input.slot,
    value,
    measuredAt: normalizedEventTime(input.measuredAt, input.date, '测量时间'),
    note: String(input.note ?? '').trim(),
    createdAt: input.createdAt ?? now(),
    updatedAt: now(),
  };
}

export function normalizeMeal(input) {
  if (!isValidDate(input.date)) throw new Error('日期格式不正确');
  if (typeof input.meal !== 'string' || MEAL_IDS[input.meal] !== true) {
    throw new Error('餐次不正确');
  }
  if (typeof input.foods !== 'string') throw new Error('请填写吃了什么');

  const foods = input.foods.trim();
  if (!foods) throw new Error('请填写吃了什么');

  return {
    id: input.id ?? crypto.randomUUID(),
    date: input.date,
    meal: input.meal,
    eatenAt: normalizedEventTime(input.eatenAt, input.date, '用餐时间'),
    foods,
    photo: input.photo ?? null,
    createdAt: input.createdAt ?? now(),
    updatedAt: now(),
  };
}
