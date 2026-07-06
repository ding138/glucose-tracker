export function resolveMealEdit(meals, input) {
  const source = meals.find((item) => item.id === input.id) ?? null;
  const target = meals.find(
    (item) => item.date === input.date && item.meal === input.meal,
  ) ?? null;

  return {
    source,
    target,
    conflict: Boolean(target && target.id !== source?.id),
  };
}

export function createMealMutationGate() {
  let currentSession = 0;
  let nextMutation = 0;
  let activeMutation = null;

  return Object.freeze({
    beginSession() {
      currentSession += 1;
      return currentSession;
    },
    invalidate() {
      currentSession += 1;
    },
    startMutation(session) {
      if (activeMutation || session !== currentSession) return null;
      activeMutation = Object.freeze({ session, id: nextMutation += 1 });
      return activeMutation;
    },
    endMutation(token) {
      if (activeMutation === token) activeMutation = null;
    },
    isCurrent(token) {
      return Boolean(
        token
        && activeMutation === token
        && token.session === currentSession,
      );
    },
    isMutating() {
      return activeMutation !== null;
    },
  });
}

export function isQuotaExceededError(error) {
  const seen = new Set();
  let current = error;

  while ((typeof current === 'object' && current !== null) || typeof current === 'function') {
    if (seen.has(current)) return false;
    seen.add(current);
    if (current.name === 'QuotaExceededError') return true;
    current = current.cause;
  }
  return false;
}

export function photoProcessingFailureMessage(existingPhoto) {
  return existingPhoto
    ? '照片处理失败，文字仍可保存，原照片保持不变'
    : '照片处理失败，文字仍可保存，照片未保存';
}

export async function saveMealWithPhotoFallback(meal, {
  existingPhoto = null,
  save,
  isCurrent = () => true,
} = {}) {
  if (!isCurrent()) return null;

  try {
    return { storedMeal: await save(meal), photoFallback: null };
  } catch (error) {
    if (!isQuotaExceededError(error) || !meal.photo) throw error;
    if (!isCurrent()) return null;
  }

  const fallbackAttempts = [];
  if (existingPhoto && meal.photo !== existingPhoto) {
    fallbackAttempts.push({ meal: { ...meal, photo: existingPhoto }, photoFallback: 'kept-existing' });
  }
  fallbackAttempts.push({ meal: { ...meal, photo: null }, photoFallback: 'omitted' });

  for (const attempt of fallbackAttempts) {
    if (!isCurrent()) return null;
    try {
      return {
        storedMeal: await save(attempt.meal),
        photoFallback: attempt.photoFallback,
      };
    } catch (error) {
      if (!isQuotaExceededError(error)) throw error;
      if (!isCurrent()) return null;
      if (attempt.photoFallback === 'omitted') throw error;
    }
  }
  return null;
}

export function shouldReleasePageResources(event) {
  return event?.persisted !== true;
}
