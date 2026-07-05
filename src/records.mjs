import { MEAL_IDS, SLOT_IDS } from './constants.mjs';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const now = () => new Date().toISOString();

export const recordKey = (item) => `${item.date}:${item.slot ?? item.meal}`;

export function normalizeGlucose(input) {
  const value = Number(input.value);

  if (!ISO_DATE.test(input.date ?? '')) throw new Error('日期格式不正确');
  if (!SLOT_IDS.has(input.slot)) throw new Error('血糖时段不正确');
  if (!Number.isFinite(value) || value <= 0 || value > 50) {
    throw new Error('请输入有效血糖值');
  }

  return {
    id: input.id ?? crypto.randomUUID(),
    date: input.date,
    slot: input.slot,
    value,
    measuredAt: input.measuredAt || `${input.date}T12:00`,
    note: String(input.note ?? '').trim(),
    createdAt: input.createdAt ?? now(),
    updatedAt: now(),
  };
}

export function normalizeMeal(input) {
  if (!ISO_DATE.test(input.date ?? '')) throw new Error('日期格式不正确');
  if (!MEAL_IDS.has(input.meal)) throw new Error('餐次不正确');

  const foods = String(input.foods ?? '').trim();
  if (!foods) throw new Error('请填写吃了什么');

  return {
    id: input.id ?? crypto.randomUUID(),
    date: input.date,
    meal: input.meal,
    eatenAt: input.eatenAt || `${input.date}T12:00`,
    foods,
    photo: input.photo ?? null,
    createdAt: input.createdAt ?? now(),
    updatedAt: now(),
  };
}
