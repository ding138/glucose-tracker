import { MEAL_IDS, SLOTS, SLOT_IDS } from './constants.mjs';

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const MAX_TREE_DEPTH = 64;
const MAX_TREE_NODES = 100_000;

function fail(message) {
  throw new Error(`备份无效：${message}`);
}

function isPlainObject(value) {
  return value !== null
    && typeof value === 'object'
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function checkSafeTree(value) {
  const stack = [{ value, depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const current = stack.pop();
    nodes += 1;
    if (nodes > MAX_TREE_NODES) fail('内容节点过多，备份过于复杂');
    if (current.depth > MAX_TREE_DEPTH) fail('内容层级过深');
    if (!current.value || typeof current.value !== 'object') continue;
    for (const key of Object.keys(current.value)) {
      if (UNSAFE_KEYS.has(key)) fail('包含不安全字段');
      stack.push({ value: current.value[key], depth: current.depth + 1 });
    }
  }
}

function realDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function realLocalDateTime(value) {
  if (typeof value !== 'string') return false;
  const match = value.match(LOCAL_DATETIME_PATTERN);
  if (!match) return false;
  const [, year, month, day, hour, minute, second = '0'] = match;
  const parts = [year, month, day, hour, minute, second].map(Number);
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]));
  return date.getUTCFullYear() === parts[0]
    && date.getUTCMonth() === parts[1] - 1
    && date.getUTCDate() === parts[2]
    && date.getUTCHours() === parts[3]
    && date.getUTCMinutes() === parts[4]
    && date.getUTCSeconds() === parts[5];
}

function isoTimestamp(value) {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_PATTERN.test(value)) return false;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return false;
  const canonical = value.endsWith('.000Z') || /\.\d{3}Z$/.test(value)
    ? value
    : value.replace(/Z$/, '.000Z');
  return parsed.toISOString() === canonical;
}

function exactFields(record, required, optional = []) {
  if (!isPlainObject(record)) fail('记录必须是对象');
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) fail(`存在未知字段 ${key}`);
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) fail(`缺少字段 ${key}`);
  }
}

function requiredString(record, key, { empty = false, max = 1000 } = {}) {
  const value = record[key];
  if (typeof value !== 'string' || (!empty && value.length === 0) || value.length > max) {
    fail(`${key} 字段不正确`);
  }
}

function validateIdentity(record) {
  requiredString(record, 'id', { max: 200 });
  if (!isoTimestamp(record.createdAt) || !isoTimestamp(record.updatedAt)) {
    fail('创建或更新时间不正确');
  }
  if (new Date(record.updatedAt) < new Date(record.createdAt)) fail('更新时间不能早于创建时间');
}

function validateGlucose(record) {
  exactFields(record, [
    'id', 'date', 'slot', 'value', 'measuredAt', 'note', 'createdAt', 'updatedAt',
  ]);
  validateIdentity(record);
  if (!realDate(record.date)) fail('血糖日期不正确');
  if (typeof record.slot !== 'string' || SLOT_IDS[record.slot] !== true) fail('血糖时段不正确');
  if (typeof record.value !== 'number' || !Number.isFinite(record.value)
    || record.value <= 0 || record.value > 50) fail('血糖值不正确');
  if (!realLocalDateTime(record.measuredAt) || !record.measuredAt.startsWith(`${record.date}T`)) {
    fail('测量时间必须与记录日期一致');
  }
  requiredString(record, 'note', { empty: true, max: 200 });
}

function dataUrlParts(value) {
  if (typeof value !== 'string') throw new TypeError('图片必须是 data URL');
  const match = value.match(/^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match || match[2].length % 4 !== 0) throw new Error('图片 data URL 不正确');
  const mime = match[1].toLowerCase();
  if (!IMAGE_TYPES.has(mime)) throw new Error('图片格式仅支持 JPEG、PNG 或 WebP');
  const payload = match[2];
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  const size = (payload.length / 4) * 3 - padding;
  if (size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 20MB');
  try {
    const decoded = atob(payload);
    if (decoded.length !== size) throw new Error('size mismatch');
    if (!hasImageMagic(mime, decoded)) throw new Error('magic mismatch');
    return { mime, decoded };
  } catch {
    throw new Error('图片 data URL 或图片内容不正确');
  }
}

function hasImageMagic(mime, binary) {
  const byte = (index) => binary.charCodeAt(index);
  if (mime === 'image/jpeg') return binary.length >= 3
    && byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff;
  if (mime === 'image/png') return binary.length >= 8
    && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      .every((value, index) => byte(index) === value);
  return binary.length >= 12
    && binary.slice(0, 4) === 'RIFF'
    && binary.slice(8, 12) === 'WEBP';
}

function validateMeal(record) {
  exactFields(record, [
    'id', 'date', 'meal', 'eatenAt', 'foods', 'photo', 'createdAt', 'updatedAt',
  ]);
  validateIdentity(record);
  if (!realDate(record.date)) fail('用餐日期不正确');
  if (typeof record.meal !== 'string' || MEAL_IDS[record.meal] !== true) fail('餐次不正确');
  if (!realLocalDateTime(record.eatenAt) || !record.eatenAt.startsWith(`${record.date}T`)) {
    fail('用餐时间必须与记录日期一致');
  }
  requiredString(record, 'foods', { max: 500 });
  if (record.photo !== null) {
    try {
      dataUrlParts(record.photo);
    } catch (error) {
      fail(error.message);
    }
  }
}

function validateJsonValue(value) {
  const stack = [value];
  while (stack.length) {
    const current = stack.pop();
    if (current === null || typeof current === 'string' || typeof current === 'boolean') continue;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) fail('设置数值必须有限');
      continue;
    }
    if (Array.isArray(current)) {
      for (const entry of current) stack.push(entry);
      continue;
    }
    if (!isPlainObject(current)) fail('设置值不正确');
    for (const entry of Object.values(current)) stack.push(entry);
  }
}

function validateSetting(record) {
  exactFields(record, ['key', 'value']);
  requiredString(record, 'key', { max: 100 });
  validateJsonValue(record.value);
  if (record.key === 'ranges') {
    if (!isPlainObject(record.value)) fail('范围设置必须是对象');
    for (const [slot, range] of Object.entries(record.value)) {
      if (SLOT_IDS[slot] !== true || !isPlainObject(range)) fail('范围设置字段不正确');
      exactFields(range, [], ['min', 'max']);
      for (const boundary of ['min', 'max']) {
        if (Object.hasOwn(range, boundary)
          && (typeof range[boundary] !== 'number' || !Number.isFinite(range[boundary]))) {
          fail('设置数值必须有限');
        }
      }
      if (Object.hasOwn(range, 'min') && Object.hasOwn(range, 'max') && range.min > range.max) {
        fail('范围最小值不能大于最大值');
      }
    }
  }
}

function rejectDuplicates(records, keys, label) {
  for (const keyOf of keys) {
    const seen = new Set();
    for (const record of records) {
      const key = keyOf(record);
      if (seen.has(key)) fail(`${label}包含重复记录`);
      seen.add(key);
    }
  }
}

function clone(value) {
  return structuredClone(value);
}

export function createBackup({ glucose, meals, settings }, exportedAt = new Date().toISOString()) {
  if (![glucose, meals, settings].every(Array.isArray)) {
    throw new TypeError('完整备份需要 glucose、meals 和 settings 数组');
  }
  return {
    version: 1,
    exportedAt,
    glucose: glucose.map(clone),
    meals: meals.map(clone),
    settings: settings.map(clone),
  };
}

export function parseBackup(text) {
  if (typeof text !== 'string') throw new TypeError('备份内容必须是文本');
  if (new Blob([text]).size > MAX_BACKUP_BYTES) throw new Error('备份不能超过 50MB');

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('备份不是有效 JSON');
  }
  checkSafeTree(data);
  if (!isPlainObject(data)) fail('根内容必须是对象');
  exactFields(data, ['version', 'exportedAt', 'glucose', 'meals', 'settings']);
  if (data.version !== 1) fail('版本不受支持');
  if (!isoTimestamp(data.exportedAt)) fail('导出时间不正确');
  for (const key of ['glucose', 'meals', 'settings']) {
    if (!Array.isArray(data[key])) fail(`${key} 必须是数组`);
  }

  data.glucose.forEach(validateGlucose);
  data.meals.forEach(validateMeal);
  data.settings.forEach(validateSetting);
  rejectDuplicates(data.glucose, [
    (record) => record.id,
    (record) => `${record.date}:${record.slot}`,
  ], '血糖');
  rejectDuplicates(data.meals, [
    (record) => record.id,
    (record) => `${record.date}:${record.meal}`,
  ], '用餐');
  rejectDuplicates(data.settings, [(record) => record.key], '设置');
  return data;
}

export async function blobToDataUrl(blob) {
  if (!(blob instanceof Blob)) throw new TypeError('照片必须是 Blob');
  const mime = String(blob.type).toLowerCase();
  if (!IMAGE_TYPES.has(mime)) throw new Error('图片格式仅支持 JPEG、PNG 或 WebP');
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 20MB');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  if (!hasImageMagic(mime, binary)) throw new Error('图片内容与格式不匹配');
  return `data:${mime};base64,${btoa(binary)}`;
}

export function dataUrlToBlob(value) {
  const { mime, decoded } = dataUrlParts(value);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
  return new Blob([bytes], { type: mime });
}

export async function backupMealsToBlobs(meals) {
  if (!Array.isArray(meals)) throw new TypeError('meals 必须是数组');
  return meals.map((meal) => ({
    ...meal,
    photo: meal.photo === null ? null : dataUrlToBlob(meal.photo),
  }));
}

export async function restoreBackup(database, text, operations) {
  if (!operations || typeof operations.replaceAll !== 'function') {
    throw new TypeError('恢复操作需要 replaceAll');
  }
  const parsed = parseBackup(text);
  const replacement = {
    glucose: parsed.glucose,
    meals: await backupMealsToBlobs(parsed.meals),
    settings: parsed.settings,
  };
  await operations.replaceAll(database, replacement);
  return { status: 'restored', data: replacement };
}

function csvCell(value, userText = false) {
  let text = String(value ?? '');
  if (userText) {
    const visibleIndex = text.search(/\S/u);
    const leading = visibleIndex < 0 ? text : text.slice(0, visibleIndex);
    const firstVisible = visibleIndex < 0 ? '' : text[visibleIndex];
    if (/[\u0000-\u001f\u007f]/u.test(leading)
      || /^[\u0000-\u001f\u007f=+\-@]$/u.test(firstVisible)) {
      text = `'${text}`;
    }
  }
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function createGlucoseCsv(readings) {
  if (!Array.isArray(readings)) throw new TypeError('血糖记录必须是数组');
  const byDateSlot = new Map();
  for (const reading of readings) {
    if (!realDate(reading?.date) || SLOT_IDS[reading?.slot] !== true) continue;
    byDateSlot.set(`${reading.date}:${reading.slot}`, reading);
  }
  const dates = [...new Set(readings.map((reading) => reading?.date).filter(realDate))]
    .sort((left, right) => right.localeCompare(left));
  const header = ['日期'];
  for (const [, label] of SLOTS) header.push(label, `${label}时间`, `${label}备注`);
  const rows = [];
  for (const date of dates) {
    const row = [date];
    for (const [slot] of SLOTS) {
      const reading = byDateSlot.get(`${date}:${slot}`);
      row.push(
        csvCell(reading?.value ?? ''),
        csvCell(reading?.measuredAt ?? '', true),
        csvCell(reading?.note ?? '', true),
      );
    }
    rows.push(row.join(','));
  }
  return `\ufeff${[header.map((cell) => csvCell(cell)).join(','), ...rows].join('\r\n')}`;
}
