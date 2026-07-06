export const SLOTS = Object.freeze([
  Object.freeze(['fasting', '空腹']),
  Object.freeze(['breakfast_before', '早餐前']),
  Object.freeze(['breakfast_after', '早餐后']),
  Object.freeze(['lunch_before', '午餐前']),
  Object.freeze(['lunch_after', '午餐后']),
  Object.freeze(['dinner_before', '晚餐前']),
  Object.freeze(['dinner_after', '晚餐后']),
  Object.freeze(['bedtime', '睡前']),
]);

export const MEALS = Object.freeze([
  Object.freeze(['breakfast', '早餐']),
  Object.freeze(['lunch', '午餐']),
  Object.freeze(['dinner', '晚餐']),
]);

export const MEAL_HISTORY_LIMIT = 10;

export const SLOT_IDS = Object.freeze(Object.fromEntries(SLOTS.map(([id]) => [id, true])));
export const MEAL_IDS = Object.freeze(Object.fromEntries(MEALS.map(([id]) => [id, true])));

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
  fasting: Object.freeze({ min: 5, max: 6.5 }),
  breakfast_after: Object.freeze({ min: 7, max: 9 }),
  lunch_after: Object.freeze({ min: 7, max: 9 }),
  dinner_after: Object.freeze({ min: 7, max: 9 }),
});
