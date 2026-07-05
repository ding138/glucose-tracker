import { AFTER_TO_MEAL, BEFORE_FOR_AFTER } from './constants.mjs';

function round(value) {
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.abs(value) * 100;
  const tolerance = Number.EPSILON * Math.max(1, scaled) * 10;
  return sign * Math.round(scaled + tolerance) / 100;
}
const average = (values) => (
  values.length === 0
    ? null
    : round(values.reduce((total, value) => total + value, 0) / values.length)
);

function foodsFor(meal) {
  if (!meal) return [];
  return [...new Set(meal.foods
    .split(/[、,，;；\r\n]+/)
    .map((food) => food.trim())
    .filter(Boolean))];
}

const associationDifference = (association) => (
  association.withoutAverage === null
    ? 0
    : association.withAverage - association.withoutAverage
);

export function buildMealInsight(date, afterSlot, readings, meals) {
  if (!Object.hasOwn(AFTER_TO_MEAL, afterSlot)) return null;

  const reading = readings.find((item) => item.date === date && item.slot === afterSlot);
  if (!reading) return null;

  const mealType = AFTER_TO_MEAL[afterSlot];
  const meal = meals.find((item) => item.date === date && item.meal === mealType) ?? null;
  const beforeReading = readings.find((item) => (
    item.date === date && item.slot === BEFORE_FOR_AFTER[afterSlot]
  ));
  const comparableReadings = readings.filter((item) => item.slot === afterSlot);
  const historyValues = comparableReadings
    .filter((item) => item.date !== date)
    .map((item) => item.value);
  const comparableMeals = comparableReadings.flatMap((item) => {
    const matchingMeal = meals.find((candidate) => (
      candidate.date === item.date && candidate.meal === mealType
    ));
    return matchingMeal ? [{ value: item.value, foods: foodsFor(matchingMeal) }] : [];
  });
  const foodCounts = new Map();
  for (const item of comparableMeals) {
    for (const food of item.foods) {
      foodCounts.set(food, (foodCounts.get(food) ?? 0) + 1);
    }
  }
  const associations = [...foodCounts]
    .filter(([, count]) => count >= 2)
    .map(([food, count]) => {
      const withValues = comparableMeals
        .filter((item) => item.foods.includes(food))
        .map((item) => item.value);
      const withoutValues = comparableMeals
        .filter((item) => !item.foods.includes(food))
        .map((item) => item.value);
      return {
        food,
        count,
        withAverage: average(withValues),
        withoutAverage: average(withoutValues),
      };
    })
    .sort((left, right) => associationDifference(right) - associationDifference(left));

  return {
    reading,
    meal,
    delta: beforeReading ? round(reading.value - beforeReading.value) : null,
    historyAverage: average(historyValues),
    associations,
  };
}
