import { MAX_FILE_BYTES, compressPhoto } from './photo.mjs';
import {
  MAX_BACKUP_BYTES,
  blobToDataUrl,
  createGlucoseCsv,
  restoreBackup,
} from './backup.mjs';
import { AFTER_TO_MEAL, SLOTS } from './constants.mjs';
import {
  buildBackupText,
  createDownloadUrlRegistry,
  createPersistenceCoordinator,
} from './data-ops.mjs';
import { buildMealInsight } from './insights.mjs';
import {
  createMealMutationGate,
  resolveMealEdit,
  saveMealWithPhotoFallback,
  shouldReleasePageResources,
} from './meal-state.mjs';
import { normalizeGlucose, normalizeMeal } from './records.mjs';
import { registerOffline } from './pwa.mjs';
import {
  deleteRecord,
  listAllStores,
  listStore,
  openDatabase,
  putRecord,
  putSetting,
  replaceAll,
} from './storage.mjs';
import {
  createSessionGate,
  mealForTime,
  mealLabel,
  mergeRanges,
  mutationFeedback,
  normalizeRangeSettings,
  recentDates,
  renderFilledCellDetail,
  renderGrid,
  renderInsight,
  renderTodayMeals,
  renderTrend,
  slotLabel,
} from './ui.mjs';

const grid = document.querySelector('#grid');
const glucoseDialog = document.querySelector('#glucose-dialog');
const glucoseForm = document.querySelector('#glucose-form');
const glucoseTitle = document.querySelector('#glucose-title');
const glucoseError = document.querySelector('#glucose-error');
const detailSheet = document.querySelector('#detail-sheet');
const detailContent = document.querySelector('#detail-content');
const detailError = document.querySelector('#detail-error');
const todayMeals = document.querySelector('#today-meals');
const openMealDialogButton = document.querySelector('#open-meal-dialog');
const mealDialog = document.querySelector('#meal-dialog');
const mealForm = document.querySelector('#meal-form');
const mealTitle = document.querySelector('#meal-title');
const mealPhotoPreview = document.querySelector('#meal-photo-preview');
const mealPhotoImage = mealPhotoPreview.querySelector('img');
const mealPhotoStatus = document.querySelector('#meal-photo-status');
const mealError = document.querySelector('#meal-error');
const mealDeleteButton = mealForm.querySelector('[data-action="delete-meal"]');
const announcer = document.querySelector('#announcer');
const viewButtons = document.querySelectorAll('[data-view-target]');
const views = document.querySelectorAll('[data-view]');
const trendSlot = document.querySelector('#trend-slot');
const trendChart = document.querySelector('#trend-chart');
const trendDayButtons = document.querySelectorAll('[data-days]');
const rangesForm = document.querySelector('#ranges-form');
const rangesError = document.querySelector('#ranges-error');
const exportJsonButton = document.querySelector('#export-json');
const exportCsvButton = document.querySelector('#export-csv');
const importInput = document.querySelector('#import-json');
const dataStatus = document.querySelector('#data-status');
const persistenceStatus = document.querySelector('#persistence-status');
const pwaStatus = document.querySelector('#pwa-status');
const sessionGate = createSessionGate();
const dataOperationGate = createSessionGate();
const mealMutationGate = createMealMutationGate();
const mealPhotoUrls = new Map();
const downloadUrlRegistry = createDownloadUrlRegistry();
const { pendingDownloadUrls } = downloadUrlRegistry;
const pendingPersistenceIdleUi = new Set();
const persistenceCoordinator = createPersistenceCoordinator({
  onStateChange(busy, label) {
    persistenceStatus.hidden = !busy;
    persistenceStatus.textContent = busy ? `数据操作进行中：${label}` : '';
    if (busy) announce('数据操作进行中');
    if (!busy) {
      const callbacks = [...pendingPersistenceIdleUi];
      pendingPersistenceIdleUi.clear();
      for (const callback of callbacks) callback();
    }
    syncDataControls();
  },
});

let database;
let readings = [];
let meals = [];
let settings = [];
let selectedReading = null;
let mealPreviewUrl = '';
let mealSession = 0;
let trendDays = 7;
let dataOperationActive = false;

function announce(message) {
  announcer.textContent = '';
  requestAnimationFrame(() => { announcer.textContent = message; });
}

function localDateTime(date) {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${date}T${hours}:${minutes}`;
}

function configuredRanges() {
  const record = settings.find((item) => item.key === 'ranges');
  return record?.value ?? record?.ranges ?? {};
}

function paintTrend() {
  trendChart.innerHTML = renderTrend(readings, {
    slot: trendSlot.value,
    days: trendDays,
    endDate: recentDates(1)[0],
  });
}

function fillRangeForm() {
  const stored = settings.find((item) => item.key === 'ranges');
  const ranges = stored ? mergeRanges(configuredRanges()) : mergeRanges();
  for (const [slot] of SLOTS) {
    rangesForm.elements[`${slot}-min`].value = ranges[slot]?.min ?? '';
    rangesForm.elements[`${slot}-max`].value = ranges[slot]?.max ?? '';
  }
}

function syncDataControls() {
  const disabled = dataOperationActive || persistenceCoordinator.isBusy();
  for (const control of [exportJsonButton, exportCsvButton, importInput]) {
    control.disabled = disabled;
  }
  document.querySelector('.import-button')?.setAttribute('aria-disabled', String(disabled));
}

function restoreWhenPersistenceIdle(callback) {
  if (persistenceCoordinator.isBusy()) {
    pendingPersistenceIdleUi.add(callback);
    return;
  }
  callback();
}

function beginDataOperation() {
  if (dataOperationActive) {
    announce('正在处理另一项数据操作，请稍后再试');
    return null;
  }
  dataOperationActive = true;
  const token = dataOperationGate.begin();
  syncDataControls();
  dataStatus.classList.remove('is-critical');
  dataStatus.textContent = '正在处理…';
  return token;
}

function finishDataOperation(token) {
  if (!dataOperationGate.isCurrent(token)) return;
  dataOperationActive = false;
  syncDataControls();
}

function updateDataStatus(token, message, critical = false) {
  if (!dataOperationGate.isCurrent(token)) return;
  dataStatus.textContent = message;
  dataStatus.classList.toggle('is-critical', critical);
  announce(message);
}

function downloadBlob(blob, filename) {
  const url = downloadUrlRegistry.create(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  downloadUrlRegistry.releaseLater(url, 60_000);
}

async function exportJson(token) {
  const snapshot = await persistenceCoordinator.runExclusive(
    '准备完整备份',
    () => listAllStores(database),
  );
  if (!dataOperationGate.isCurrent(token)) return;
  const text = await buildBackupText(snapshot, { blobToDataUrl });
  if (!dataOperationGate.isCurrent(token)) return;
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const date = recentDates(1)[0];
  downloadBlob(blob, `血糖记录-${date}.json`);
  updateDataStatus(token, '完整备份已导出');
}

async function exportCsv(token) {
  const snapshot = await persistenceCoordinator.runExclusive(
    '准备 CSV',
    () => listAllStores(database),
  );
  if (!dataOperationGate.isCurrent(token)) return;
  const blob = new Blob([createGlucoseCsv(snapshot.glucose)], { type: 'text/csv;charset=utf-8' });
  const date = recentDates(1)[0];
  downloadBlob(blob, `血糖记录-${date}.csv`);
  updateDataStatus(token, 'CSV 已导出');
}

function paintGrid() {
  grid.innerHTML = renderGrid(recentDates(30), readings, configuredRanges());
  grid.removeAttribute('aria-busy');
}

function revokeMealCardPhotoUrls() {
  for (const url of mealPhotoUrls.values()) URL.revokeObjectURL(url);
  mealPhotoUrls.clear();
}

function clearMealPreview() {
  if (mealPreviewUrl) URL.revokeObjectURL(mealPreviewUrl);
  mealPreviewUrl = '';
  mealPhotoImage.removeAttribute('src');
  mealPhotoImage.alt = '';
  mealPhotoPreview.hidden = true;
}

function showMealPreview(photo, meal) {
  clearMealPreview();
  if (!(photo instanceof Blob) || photo.size <= 0) return;
  mealPreviewUrl = URL.createObjectURL(photo);
  mealPhotoImage.src = mealPreviewUrl;
  mealPhotoImage.alt = `${mealLabel(meal)}用餐照片`;
  mealPhotoPreview.hidden = false;
}

function setMealFormDisabled(disabled) {
  for (const control of mealForm.querySelectorAll('button, input, select, textarea')) {
    control.disabled = disabled;
  }
}

function paintMeals() {
  revokeMealCardPhotoUrls();
  const today = recentDates(1)[0];
  for (const meal of meals) {
    if (!(meal.photo instanceof Blob) || meal.photo.size <= 0) continue;
    const photoUrl = URL.createObjectURL(meal.photo);
    mealPhotoUrls.set(meal.id, photoUrl);
  }
  todayMeals.innerHTML = renderTodayMeals(today, meals, mealPhotoUrls);
  todayMeals.removeAttribute('aria-busy');
}

function paintDetail() {
  if (!selectedReading) return;
  const insight = buildMealInsight(
    selectedReading.date,
    selectedReading.slot,
    readings,
    meals,
  );
  if (!insight) {
    detailContent.innerHTML = renderFilledCellDetail(selectedReading);
    return;
  }
  const activeRanges = mergeRanges(configuredRanges());
  const max = Number(activeRanges[selectedReading.slot]?.max);
  const isHigh = Number.isFinite(max) && Number(selectedReading.value) > max;
  const photoUrl = insight.meal ? mealPhotoUrls.get(insight.meal.id) ?? '' : '';
  detailContent.innerHTML = renderInsight(insight, {
    slotLabel: slotLabel(selectedReading.slot),
    photoUrl,
    isHigh,
  });
}

function refreshOpenDetail() {
  if (!detailSheet.open || !selectedReading) return;
  const currentReading = readings.find((item) => item.id === selectedReading.id);
  if (!currentReading) {
    detailSheet.close();
    selectedReading = null;
    return;
  }
  selectedReading = currentReading;
  paintDetail();
}

async function loadRecords() {
  [readings, meals, settings] = await Promise.all([
    listStore(database, 'glucose'),
    listStore(database, 'meals'),
    listStore(database, 'settings'),
  ]);
  paintGrid();
  paintMeals();
  paintTrend();
  fillRangeForm();
  refreshOpenDetail();
}

function openEditor(reading = null, cell = null) {
  sessionGate.begin();
  glucoseForm.reset();
  glucoseError.textContent = '';
  glucoseForm.querySelector('[type="submit"]').disabled = false;
  const date = reading?.date ?? cell?.dataset.date;
  const slot = reading?.slot ?? cell?.dataset.slot;
  glucoseTitle.textContent = reading ? '编辑记录' : `记录${slotLabel(slot)}`;
  glucoseForm.elements.date.value = date;
  glucoseForm.elements.slot.value = slot;
  glucoseForm.elements.id.value = reading?.id ?? '';
  glucoseForm.elements.value.value = reading?.value ?? '';
  glucoseForm.elements.measuredAt.value = reading?.measuredAt
    ?? localDateTime(date);
  glucoseForm.elements.note.value = reading?.note ?? '';
  glucoseDialog.showModal();
}

glucoseDialog.addEventListener('close', () => {
  sessionGate.begin();
  glucoseError.textContent = '';
});

function openMealEditor(meal = null, defaults = {}) {
  mealSession = mealMutationGate.beginSession();
  mealForm.reset();
  clearMealPreview();
  mealError.textContent = '';
  mealPhotoStatus.textContent = '';
  setMealFormDisabled(false);
  const date = meal?.date ?? defaults.date ?? recentDates(1)[0];
  const mealKind = meal?.meal ?? defaults.meal ?? mealForTime();
  mealTitle.textContent = meal ? '编辑用餐' : '记录用餐';
  mealForm.elements.date.value = date;
  mealForm.elements.id.value = meal?.id ?? '';
  mealForm.elements.meal.value = mealKind;
  mealForm.elements.eatenAt.value = meal?.eatenAt ?? localDateTime(date);
  mealForm.elements.foods.value = meal?.foods ?? '';
  mealDeleteButton.hidden = !meal;
  mealDeleteButton.disabled = false;
  if (meal?.photo) showMealPreview(meal.photo, mealKind);
  mealDialog.showModal();
}

mealDialog.addEventListener('close', () => {
  mealMutationGate.invalidate();
  clearMealPreview();
  mealError.textContent = '';
  mealPhotoStatus.textContent = '';
});

mealDialog.addEventListener('cancel', (event) => {
  if (mealMutationGate.isMutating()) event.preventDefault();
});

openMealDialogButton.addEventListener('click', () => openMealEditor());

todayMeals.addEventListener('click', (event) => {
  const actionButton = event.target.closest('[data-action]');
  if (!actionButton) return;
  if (actionButton.dataset.action === 'edit-meal') {
    const meal = meals.find((item) => item.id === actionButton.dataset.id);
    if (meal) openMealEditor(meal);
    return;
  }
  if (actionButton.dataset.action === 'add-meal') {
    openMealEditor(null, {
      date: actionButton.dataset.date,
      meal: actionButton.dataset.meal,
    });
  }
});

mealForm.elements.photo.addEventListener('change', () => {
  mealPhotoStatus.textContent = '';
  const file = mealForm.elements.photo.files?.[0];
  const existing = meals.find((item) => item.id === mealForm.elements.id.value);
  if (!file) {
    showMealPreview(existing?.photo, mealForm.elements.meal.value);
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    mealForm.elements.photo.value = '';
    showMealPreview(existing?.photo, mealForm.elements.meal.value);
    mealPhotoStatus.textContent = '照片不能超过 20MB，最长边将压缩到 2048 像素。';
    return;
  }
  showMealPreview(file, mealForm.elements.meal.value);
});

mealForm.elements.meal.addEventListener('change', () => {
  if (!mealPreviewUrl) return;
  mealPhotoImage.alt = `${mealLabel(mealForm.elements.meal.value)}用餐照片`;
});

grid.addEventListener('click', (event) => {
  const cell = event.target.closest('.glucose-cell');
  if (!cell) return;
  const reading = readings.find((item) => item.id === cell.dataset.id);
  if (!reading) {
    openEditor(null, cell);
    return;
  }
  selectedReading = reading;
  detailError.textContent = '';
  paintDetail();
  detailSheet.showModal();
});

glucoseForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const session = sessionGate.capture();
  glucoseError.textContent = '';
  const submitButton = glucoseForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const input = Object.fromEntries(new FormData(glucoseForm));
    if (!input.id) delete input.id;
    const normalized = normalizeGlucose(input);
    await persistenceCoordinator.runExclusive(
      '保存血糖',
      () => putRecord(database, 'glucose', normalized, 'dateSlot', [normalized.date, normalized.slot]),
    );
    announce(mutationFeedback('save', 'success'));
  } catch (error) {
    if (sessionGate.isCurrent(session)) {
      glucoseError.textContent = mutationFeedback('save', 'mutation-error', error?.message);
      restoreWhenPersistenceIdle(() => {
        if (sessionGate.isCurrent(session) && glucoseDialog.open) submitButton.disabled = false;
      });
    }
    return;
  }

  if (sessionGate.isCurrent(session)) glucoseDialog.close();
  try {
    await loadRecords();
  } catch {
    announce(mutationFeedback('save', 'refresh-error'));
  }
});

mealForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  mealError.textContent = '';
  mealPhotoStatus.textContent = '';
  const formData = new FormData(mealForm);
  const input = Object.fromEntries(formData);
  const resolution = resolveMealEdit(meals, input);
  if (resolution.conflict) {
    mealError.textContent = `该日期的${mealLabel(input.meal)}已有记录，请先编辑或删除原记录`;
    return;
  }

  const mutation = mealMutationGate.startMutation(mealSession);
  if (!mutation) {
    mealError.textContent = '正在处理另一项用餐操作，请稍后重试';
    return;
  }
  setMealFormDisabled(true);
  let photoWarning = '';
  let photoFallback = null;
  let storedMeal;

  try {
    storedMeal = await persistenceCoordinator.runExclusive(
      '保存用餐',
      async () => {
        const existing = resolution.source ?? resolution.target;
        const existingPhoto = existing?.photo ?? null;
        input.photo = existingPhoto;
        if (existing) {
          input.id = existing.id;
          input.createdAt = existing.createdAt;
        } else if (!input.id) {
          delete input.id;
        }

        const photo = formData.get('photo');
        if (photo instanceof Blob && photo.size > 0) {
          try {
            input.photo = await compressPhoto(photo, { maxEdge: 2048 });
          } catch {
            photoWarning = '照片处理失败（最大 20MB，最长边 2048 像素）';
          }
        }

        if (!mealMutationGate.isCurrent(mutation)) return null;
        const normalized = normalizeMeal(input);
        if (!mealMutationGate.isCurrent(mutation)) return null;
        const fallbackResult = await saveMealWithPhotoFallback(normalized, {
          existingPhoto: existingPhoto,
          isCurrent: () => mealMutationGate.isCurrent(mutation),
          save: (candidate) => {
            return putRecord(
              database,
              'meals',
              candidate,
              'dateMeal',
              [candidate.date, candidate.meal],
            );
          },
        });
        if (!fallbackResult) return null;
        photoFallback = fallbackResult.photoFallback;
        return fallbackResult.storedMeal;
      }
    );
    if (!storedMeal) return;
    if (!mealMutationGate.isCurrent(mutation)) return;
    const quotaWarning = photoFallback === 'kept-existing'
      ? '存储空间不足，文字已保存，照片未更新'
      : photoFallback === 'omitted'
        ? '存储空间不足，文字已保存，照片未保存'
        : '';
    const saveWarning = quotaWarning || (photoWarning
      ? `${photoWarning}，文字记录已保存，原照片保持不变。`
      : '');
    announce(saveWarning || mutationFeedback('save', 'success'));

    try {
      await loadRecords();
    } catch {
      if (mealMutationGate.isCurrent(mutation)) {
        announce(mutationFeedback('save', 'refresh-error'));
      }
    }

    if (!mealMutationGate.isCurrent(mutation)) return;
    if (saveWarning) {
      mealForm.elements.id.value = storedMeal.id;
      mealForm.elements.photo.value = '';
      mealDeleteButton.hidden = false;
      mealTitle.textContent = '编辑用餐';
      showMealPreview(storedMeal.photo, storedMeal.meal);
      mealPhotoStatus.textContent = saveWarning;
      return;
    }
    mealDialog.close();
  } catch (error) {
    if (mealMutationGate.isCurrent(mutation)) {
      mealError.textContent = mutationFeedback('save', 'mutation-error', error?.message);
    }
  } finally {
    const isCurrent = mealMutationGate.isCurrent(mutation);
    mealMutationGate.endMutation(mutation);
    if (isCurrent) {
      restoreWhenPersistenceIdle(() => {
        if (mealDialog.open && mealSession === mutation.session && !mealMutationGate.isMutating()) {
          setMealFormDisabled(false);
        }
      });
    }
  }
});

mealForm.addEventListener('click', async (event) => {
  const deleteButton = event.target.closest('[data-action="delete-meal"]');
  if (!deleteButton) return;
  const mealId = mealForm.elements.id.value;
  const meal = meals.find((item) => item.id === mealId);
  if (!meal) {
    mealError.textContent = '记录不存在或已更新';
    return;
  }
  if (!confirm('确定删除这条用餐记录吗？')) return;
  mealSession = mealMutationGate.beginSession();
  const mutation = mealMutationGate.startMutation(mealSession);
  if (!mutation) {
    mealError.textContent = '正在处理另一项用餐操作，请稍后重试';
    return;
  }
  mealError.textContent = '';
  setMealFormDisabled(true);

  try {
    if (!mealMutationGate.isCurrent(mutation)) return;
    await persistenceCoordinator.runExclusive(
      '删除用餐',
      () => deleteRecord(database, 'meals', meal.id),
    );
    if (!mealMutationGate.isCurrent(mutation)) return;
    announce(mutationFeedback('delete', 'success'));

    try {
      await loadRecords();
    } catch {
      if (mealMutationGate.isCurrent(mutation)) {
        announce(mutationFeedback('delete', 'refresh-error'));
      }
    }

    if (mealMutationGate.isCurrent(mutation)) mealDialog.close();
  } catch (error) {
    if (mealMutationGate.isCurrent(mutation)) {
      mealError.textContent = mutationFeedback('delete', 'mutation-error', error?.message);
    }
  } finally {
    const isCurrent = mealMutationGate.isCurrent(mutation);
    mealMutationGate.endMutation(mutation);
    if (isCurrent) {
      restoreWhenPersistenceIdle(() => {
        if (mealDialog.open && mealSession === mutation.session && !mealMutationGate.isMutating()) {
          setMealFormDisabled(false);
        }
      });
    }
  }
});

detailSheet.addEventListener('click', async (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action || !selectedReading) return;
  if (action === 'edit') {
    const reading = selectedReading;
    detailSheet.close();
    openEditor(reading);
    return;
  }
  if (action === 'edit-meal') {
    const mealType = AFTER_TO_MEAL[selectedReading.slot];
    if (!mealType) return;
    const actionButton = event.target.closest('[data-action="edit-meal"]');
    const meal = meals.find((item) => item.id === actionButton?.dataset.id)
      ?? meals.find((item) => item.date === selectedReading.date && item.meal === mealType)
      ?? null;
    const defaults = { date: selectedReading.date, meal: mealType };
    detailSheet.close();
    openMealEditor(meal, defaults);
    return;
  }
  if (action === 'delete' && confirm('确定删除这条血糖记录吗？')) {
    const deleteButton = event.target.closest('button');
    const reading = selectedReading;
    detailError.textContent = '';
    deleteButton.disabled = true;
    try {
      await persistenceCoordinator.runExclusive(
        '删除血糖',
        () => deleteRecord(database, 'glucose', reading.id),
      );
      announce(mutationFeedback('delete', 'success'));
    } catch (error) {
      const message = mutationFeedback('delete', 'mutation-error', error?.message);
      announce(message);
      if (detailSheet.open && selectedReading?.id === reading.id) {
        detailError.textContent = message;
        restoreWhenPersistenceIdle(() => {
          if (detailSheet.open && selectedReading?.id === reading.id) deleteButton.disabled = false;
        });
      }
      return;
    }

    if (detailSheet.open && selectedReading?.id === reading.id) {
      detailSheet.close();
      selectedReading = null;
    }
    try {
      await loadRecords();
    } catch {
      announce(mutationFeedback('delete', 'refresh-error'));
    }
  }
});

for (const button of viewButtons) {
  button.addEventListener('click', () => {
    const target = button.dataset.viewTarget;
    for (const view of views) view.hidden = view.dataset.view !== target;
    for (const navigationButton of viewButtons) {
      const selected = navigationButton === button;
      navigationButton.classList.toggle('is-active', selected);
      if (selected) navigationButton.setAttribute('aria-current', 'page');
      else navigationButton.removeAttribute('aria-current');
    }
    if (target === 'trend') paintTrend();
    if (target === 'stats') fillRangeForm();
  });
}

trendSlot.addEventListener('change', paintTrend);
for (const button of trendDayButtons) {
  button.addEventListener('click', () => {
    trendDays = Number(button.dataset.days);
    for (const dayButton of trendDayButtons) {
      dayButton.setAttribute('aria-pressed', String(dayButton === button));
    }
    paintTrend();
  });
}

rangesForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  rangesError.textContent = '';
  const submitButton = rangesForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const input = {};
    for (const [slot] of SLOTS) {
      input[slot] = {
        min: rangesForm.elements[`${slot}-min`].value,
        max: rangesForm.elements[`${slot}-max`].value,
      };
    }
    const ranges = normalizeRangeSettings(input);
    await persistenceCoordinator.runExclusive(
      '保存范围',
      () => putSetting(database, 'ranges', ranges),
    );
    const record = { key: 'ranges', value: ranges };
    settings = [...settings.filter((item) => item.key !== 'ranges'), record];
    paintGrid();
    fillRangeForm();
    announce('个人范围已保存');
  } catch (error) {
    rangesError.textContent = error?.message || '范围保存失败，请稍后重试';
  } finally {
    restoreWhenPersistenceIdle(() => { submitButton.disabled = false; });
  }
});

exportJsonButton.addEventListener('click', async () => {
  const token = beginDataOperation();
  if (token === null) return;
  try {
    await exportJson(token);
  } catch (error) {
    updateDataStatus(token, `备份导出失败：${error?.message || '请稍后重试'}`);
  } finally {
    finishDataOperation(token);
  }
});

exportCsvButton.addEventListener('click', async () => {
  const token = beginDataOperation();
  if (token === null) return;
  try {
    await exportCsv(token);
  } catch (error) {
    updateDataStatus(token, `CSV 导出失败：${error?.message || '请稍后重试'}`);
  } finally {
    finishDataOperation(token);
  }
});

importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  if (!file) return;
  if (!confirm('恢复将覆盖当前全部本地数据，确定继续吗？')) return;
  const token = beginDataOperation();
  if (token === null) return;

  try {
    if (file.size > MAX_BACKUP_BYTES) throw new Error('备份不能超过 50MB');
    await persistenceCoordinator.runExclusive('恢复备份', async () => {
      const text = await file.text();
      await restoreBackup(database, text, { replaceAll });
    });
    if (!dataOperationGate.isCurrent(token)) return;
    try {
      await loadRecords();
    } catch {
      updateDataStatus(token, '备份已恢复，但页面刷新失败，请重新打开页面');
      return;
    }
    updateDataStatus(token, '备份恢复成功');
  } catch (error) {
    updateDataStatus(token, `恢复失败，原数据已保留：${error?.message || '文件无效'}`);
  } finally {
    finishDataOperation(token);
  }
});

document.addEventListener('click', (event) => {
  const dialogId = event.target.closest('[data-close]')?.dataset.close;
  if (dialogId) document.getElementById(dialogId)?.close();
});

async function start() {
  try {
    database = await openDatabase();
    await loadRecords();
  } catch (error) {
    grid.removeAttribute('aria-busy');
    grid.innerHTML = '<p class="empty-state">记录加载失败，请刷新后重试。</p>';
    todayMeals.removeAttribute('aria-busy');
    todayMeals.innerHTML = '<p class="empty-state">用餐记录加载失败，请刷新后重试。</p>';
    announce(`加载失败：${error?.message || '请稍后重试'}`);
  }
}

function showPwaStatus(message) {
  pwaStatus.textContent = message;
  pwaStatus.hidden = false;
  announce(message);
}

window.addEventListener('load', () => {
  if (!('serviceWorker' in navigator)) return;
  registerOffline({ serviceWorker: navigator.serviceWorker, onStatus: showPwaStatus });
});

window.addEventListener('pagehide', (event) => {
  if (!shouldReleasePageResources(event)) return;
  if (pendingDownloadUrls.size > 0) downloadUrlRegistry.releaseAll();
  revokeMealCardPhotoUrls();
  clearMealPreview();
});

start();
