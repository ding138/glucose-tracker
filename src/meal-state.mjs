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

export function shouldReleasePageResources(event) {
  return event?.persisted !== true;
}
