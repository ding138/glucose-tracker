import { AFTER_TO_MEAL, BEFORE_FOR_AFTER } from './constants.mjs';

function round(value) {
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.abs(value) * 100;
  const tolerance = Number.EPSILON * Math.max(1, scaled) * 10;
  return sign * Math.round(scaled + tolerance) / 100;
}
const average = (sum, count) => (
  count === 0
    ? null
    : round(sum / count)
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

function shouldReplace(current, candidate) {
  const currentTime = Date.parse(current.updatedAt);
  const candidateTime = Date.parse(candidate.updatedAt);

  if (!Number.isFinite(currentTime)
    || !Number.isFinite(candidateTime)
    || currentTime === candidateTime) {
    return true;
  }
  return candidateTime > currentTime;
}

function indexBy(items, keyFor) {
  const index = new Map();
  for (const item of items) {
    const key = keyFor(item);
    const current = index.get(key);
    if (!current || shouldReplace(current, item)) index.set(key, item);
  }
  return index;
}

export function buildMealInsight(date, afterSlot, readings, meals) {
  if (!Object.hasOwn(AFTER_TO_MEAL, afterSlot)) return null;

  const readingIndex = indexBy(readings, (item) => `${item.date}:${item.slot}`);
  const mealIndex = indexBy(meals, (item) => `${item.date}:${item.meal}`);
  const reading = readingIndex.get(`${date}:${afterSlot}`);
  if (!reading) return null;

  const mealType = AFTER_TO_MEAL[afterSlot];
  const meal = mealIndex.get(`${date}:${mealType}`) ?? null;
  const beforeReading = readingIndex.get(`${date}:${BEFORE_FOR_AFTER[afterSlot]}`);
  let historySum = 0;
  let historyCount = 0;
  let mealSum = 0;
  let mealCount = 0;
  const foodStats = new Map();

  for (const item of readingIndex.values()) {
    if (item.slot !== afterSlot) continue;

    if (item.date !== date) {
      historySum += item.value;
      historyCount += 1;
    }

    const matchingMeal = mealIndex.get(`${item.date}:${mealType}`);
    if (!matchingMeal) continue;

    mealSum += item.value;
    mealCount += 1;
    for (const food of foodsFor(matchingMeal)) {
      const stats = foodStats.get(food) ?? { count: 0, sum: 0 };
      stats.count += 1;
      stats.sum += item.value;
      foodStats.set(food, stats);
    }
  }

  const associations = [...foodStats]
    .filter(([, stats]) => stats.count >= 2)
    .map(([food, stats]) => {
      const withoutCount = mealCount - stats.count;
      return {
        food,
        count: stats.count,
        withAverage: average(stats.sum, stats.count),
        withoutAverage: average(mealSum - stats.sum, withoutCount),
        withoutCount,
      };
    })
    .sort((left, right) => (
      associationDifference(right) - associationDifference(left)
      || left.food.localeCompare(right.food)
    ));

  return {
    reading,
    meal,
    delta: beforeReading ? round(reading.value - beforeReading.value) : null,
    historyAverage: average(historySum, historyCount),
    associations,
  };
}
