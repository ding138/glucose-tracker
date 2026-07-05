export const SLOTS = Object.freeze([
  ['fasting', '空腹'],
  ['breakfast_before', '早餐前'],
  ['breakfast_after', '早餐后'],
  ['lunch_before', '午餐前'],
  ['lunch_after', '午餐后'],
  ['dinner_before', '晚餐前'],
  ['dinner_after', '晚餐后'],
  ['bedtime', '睡前'],
]);

export const MEALS = Object.freeze([
  ['breakfast', '早餐'],
  ['lunch', '午餐'],
  ['dinner', '晚餐'],
]);

export const SLOT_IDS = new Set(SLOTS.map(([id]) => id));
export const MEAL_IDS = new Set(MEALS.map(([id]) => id));

export const AFTER_TO_MEAL = Object.freeze({
  breakfast_after: 'breakfast',
  lunch_after: 'lunch',
  dinner_after: 'dinner',
});

export const BEFORE_FOR_AFTER = Object.freeze({
  breakfast_after: 'breakfast_before',
  lunch_after: 'lunch_before',
  dinner_after: 'dinner_before',
});

export const DEFAULT_RANGES = Object.freeze({
  fasting: { min: 5, max: 6.5 },
  breakfast_after: { min: 7, max: 9 },
  lunch_after: { min: 7, max: 9 },
  dinner_after: { min: 7, max: 9 },
});
