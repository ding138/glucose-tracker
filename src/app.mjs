import { MAX_FILE_BYTES, compressPhoto } from './photo.mjs';
import { normalizeGlucose, normalizeMeal } from './records.mjs';
import { deleteRecord, listStore, openDatabase, putRecord } from './storage.mjs';
import {
  createSessionGate,
  mealForTime,
  mealLabel,
  mutationFeedback,
  recentDates,
  renderFilledCellDetail,
  renderGrid,
  renderTodayMeals,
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
const sessionGate = createSessionGate();
const mealSessionGate = createSessionGate();
const mealCardPhotoUrls = new Set();

let database;
let readings = [];
let meals = [];
let settings = [];
let selectedReading = null;
let mealPreviewUrl = '';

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

function paintGrid() {
  grid.innerHTML = renderGrid(recentDates(30), readings, configuredRanges());
  grid.removeAttribute('aria-busy');
}

function revokeMealCardPhotoUrls() {
  for (const url of mealCardPhotoUrls) URL.revokeObjectURL(url);
  mealCardPhotoUrls.clear();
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

function paintMeals() {
  revokeMealCardPhotoUrls();
  const today = recentDates(1)[0];
  const photoUrls = new Map();
  for (const meal of meals) {
    if (meal.date !== today || !(meal.photo instanceof Blob) || meal.photo.size <= 0) continue;
    const photoUrl = URL.createObjectURL(meal.photo);
    mealCardPhotoUrls.add(photoUrl);
    photoUrls.set(meal.id, photoUrl);
  }
  todayMeals.innerHTML = renderTodayMeals(today, meals, photoUrls);
  todayMeals.removeAttribute('aria-busy');
}

async function loadRecords() {
  [readings, meals, settings] = await Promise.all([
    listStore(database, 'glucose'),
    listStore(database, 'meals'),
    listStore(database, 'settings'),
  ]);
  paintGrid();
  paintMeals();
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
  mealSessionGate.begin();
  mealForm.reset();
  clearMealPreview();
  mealError.textContent = '';
  mealPhotoStatus.textContent = '';
  mealForm.querySelector('[type="submit"]').disabled = false;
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
  mealSessionGate.begin();
  clearMealPreview();
  mealError.textContent = '';
  mealPhotoStatus.textContent = '';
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
  detailContent.innerHTML = renderFilledCellDetail(reading);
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
    await putRecord(database, 'glucose', normalized, 'dateSlot', [normalized.date, normalized.slot]);
    announce(mutationFeedback('save', 'success'));
  } catch (error) {
    if (sessionGate.isCurrent(session)) {
      glucoseError.textContent = mutationFeedback('save', 'mutation-error', error?.message);
      submitButton.disabled = false;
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
  const session = mealSessionGate.capture();
  mealError.textContent = '';
  mealPhotoStatus.textContent = '';
  const submitButton = mealForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  let photoWarning = '';
  let storedMeal;

  try {
    const formData = new FormData(mealForm);
    const input = Object.fromEntries(formData);
    const existing = meals.find(
      (item) => item.date === input.date && item.meal === input.meal,
    ) ?? meals.find((item) => item.id === input.id);
    input.photo = existing?.photo ?? null;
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

    const normalized = normalizeMeal(input);
    storedMeal = await putRecord(
      database,
      'meals',
      normalized,
      'dateMeal',
      [normalized.date, normalized.meal],
    );
    announce(photoWarning || mutationFeedback('save', 'success'));
  } catch (error) {
    if (mealSessionGate.isCurrent(session)) {
      mealError.textContent = mutationFeedback('save', 'mutation-error', error?.message);
      submitButton.disabled = false;
    }
    return;
  }

  try {
    await loadRecords();
  } catch {
    announce(mutationFeedback('save', 'refresh-error'));
  }

  if (!mealSessionGate.isCurrent(session)) return;
  if (photoWarning) {
    mealForm.elements.id.value = storedMeal.id;
    mealForm.elements.photo.value = '';
    mealDeleteButton.hidden = false;
    mealTitle.textContent = '编辑用餐';
    showMealPreview(storedMeal.photo, storedMeal.meal);
    mealPhotoStatus.textContent = `${photoWarning}，文字记录已保存，原照片保持不变。`;
    submitButton.disabled = false;
    return;
  }
  mealDialog.close();
});

mealForm.addEventListener('click', async (event) => {
  const deleteButton = event.target.closest('[data-action="delete-meal"]');
  if (!deleteButton) return;
  const meal = meals.find((item) => item.id === mealForm.elements.id.value);
  if (!meal || !confirm('确定删除这条用餐记录吗？')) return;
  const session = mealSessionGate.capture();
  mealError.textContent = '';
  deleteButton.disabled = true;

  try {
    await deleteRecord(database, 'meals', meal.id);
    announce(mutationFeedback('delete', 'success'));
  } catch (error) {
    if (mealSessionGate.isCurrent(session)) {
      mealError.textContent = mutationFeedback('delete', 'mutation-error', error?.message);
      deleteButton.disabled = false;
    }
    return;
  }

  if (mealSessionGate.isCurrent(session)) mealDialog.close();
  try {
    await loadRecords();
  } catch {
    announce(mutationFeedback('delete', 'refresh-error'));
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
  if (action === 'delete' && confirm('确定删除这条血糖记录吗？')) {
    const deleteButton = event.target.closest('button');
    const reading = selectedReading;
    detailError.textContent = '';
    deleteButton.disabled = true;
    try {
      await deleteRecord(database, 'glucose', reading.id);
      announce(mutationFeedback('delete', 'success'));
    } catch (error) {
      const message = mutationFeedback('delete', 'mutation-error', error?.message);
      announce(message);
      if (detailSheet.open && selectedReading?.id === reading.id) {
        detailError.textContent = message;
        deleteButton.disabled = false;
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

window.addEventListener('pagehide', () => {
  revokeMealCardPhotoUrls();
  clearMealPreview();
});

start();
