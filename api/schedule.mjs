import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from '@vercel/blob';
import { novemberRows, novemberTitle } from '../schedule/november-reference.js';
import novemberSnapshot from '../schedule/november-2026.json' with { type: 'json' };
import decemberSnapshot from '../schedule/december-2026.json' with { type: 'json' };

const snapshots = { '2026-11': novemberSnapshot, '2026-12': decemberSnapshot };
const validMonth = month => typeof month === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);

function publishedMonths(schedule) {
  const months = { ...snapshots, ...schedule.months };
  const legacy = schedule.title.match(/^(?:(20\d{2})년\s*)?(\d{1,2})월(?:\s|$)/);
  if (schedule.updatedAt && !schedule.months && legacy) {
    const month = (legacy[1] ?? '2026') + '-' + legacy[2].padStart(2, '0');
    if (validMonth(month)) months[month] = { rows: schedule.rows, title: schedule.title, updatedAt: schedule.updatedAt };
  }
  return months;
}

function selectMonth(schedule, requestedMonth) {
  const months = publishedMonths(schedule);
  const availableMonths = Object.keys(months).sort().reverse();
  const month = requestedMonth ?? availableMonths[0];
  return { month, availableMonths, schedule: months[month] };
}

function currentSeoulMonth(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit'
  }).formatToParts(date);
  const year = parts.find(part => part.type === 'year').value;
  const month = parts.find(part => part.type === 'month').value;
  return year + '-' + month;
}

const pathname = 'schedule/weekly-current.json';
const previousPathname = 'schedule/weekly.json';
const credentialsPath = 'schedule/admin.json';
const deriveKey = promisify(scrypt);
const lifetime = 60 * 60 * 4;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const hash = value => createHash('sha256').update(value).digest();
const equal = (left, right) => timingSafeEqual(hash(left), hash(right));
const sign = (value, secret) => createHmac('sha256', secret).update('schedule:' + value).digest('base64url');

function json(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

function validSession(request, secret) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\d{1,12}\.[\w-]{24})\.([\w-]{43})$/);
  return token && Number(token[1].split('.')[0]) > Date.now() / 1000 && equal(token[2], sign(token[1], secret));
}

async function readCredentials() {
  const blob = await get(credentialsPath, { access: 'private', useCache: false });
  return blob ? new Response(blob.stream).json() : null;
}

async function login(request, setupCode, credentials) {
  const data = await requestJson(request, 2048);
  if (typeof data?.password !== 'string' || data.password.length > 128) {
    return json({ error: '관리자 비밀번호를 확인해 주세요.' }, 401);
  }
  if (!credentials) {
    if (data.password !== '1234') return json({ error: '초기 비밀번호를 확인해 주세요.' }, 401);
    if (data.newPassword === undefined) return json({ setupRequired: true });
    if (typeof data.setupCode !== 'string' || !equal(data.setupCode, setupCode)) {
      return json({ error: '최초 설정 코드를 확인해 주세요.' }, 401);
    }
    if (typeof data.newPassword !== 'string' || data.newPassword.length < 8 || data.newPassword.length > 128 ||
        !data.newPassword.trim() || equal(data.newPassword, setupCode)) {
      return json({ error: '설정 코드와 다른 8~128자 비밀번호를 입력해 주세요.' }, 400);
    }
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await deriveKey(data.newPassword, salt, 64)).toString('hex');
    try {
      await put(credentialsPath, JSON.stringify({ salt, passwordHash }), {
        access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false
      });
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError) && !/already exists/i.test(error?.message ?? '')) throw error;
      return json({ error: '최초 설정이 이미 완료됐습니다. 로그인 화면으로 돌아가 주세요.' }, 409);
    }
    return json({ configured: true });
  }
  if (data.newPassword !== undefined) return json({ error: '최초 설정이 이미 완료됐습니다.' }, 409);
  const passwordHash = await deriveKey(data.password, credentials.salt, 64);
  if (!equal(passwordHash, Buffer.from(credentials.passwordHash, 'hex'))) {
    return json({ error: '관리자 비밀번호를 확인해 주세요.' }, 401);
  }
  const payload = `${Math.floor(Date.now() / 1000) + lifetime}.${randomBytes(18).toString('base64url')}`;
  return json({ token: `${payload}.${sign(payload, setupCode + credentials.passwordHash)}` });
}

async function scheduleMetadata() {
  try {
    return await head(pathname);
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

async function readSchedule(forWrite = false) {
  // The download ETag can differ from the Blob API's conditional-write ETag.
  const metadata = forWrite ? await scheduleMetadata() : null;
  const current = await get(pathname, { access: 'private', useCache: false });
  const blob = current ?? await get(previousPathname, { access: 'private', useCache: false });
  if (!blob) return { rows: novemberRows, title: novemberTitle, updatedAt: null, version: null };
  const body = await new Response(blob.stream).text();
  const data = JSON.parse(body);
  if (forWrite) {
    const latest = await scheduleMetadata();
    if (metadata?.etag !== latest?.etag || Boolean(current) !== Boolean(latest)) {
      throw new BlobPreconditionFailedError();
    }
    if (latest && !latest.etag) throw new Error('Schedule Blob metadata has no write ETag');
  }
  return { rows: data.rows, title: data.title ?? '', updatedAt: data.updatedAt, months: data.months,
    version: hash(body).toString('hex'), writeEtag: metadata?.etag };
}

function cleanRows(rows) {
  if (!Array.isArray(rows) || rows.length > 150) return null;
  const clean = [];
  for (const row of rows) {
    if (!row || !Number.isInteger(row.day) || row.day < 1 || row.day > 7) return null;
    const end = row.end ?? '';
    if (typeof row.start !== 'string' || !timePattern.test(row.start) || typeof end !== 'string' ||
        (end && (!timePattern.test(end) || row.start >= end))) return null;
    const details = {};
    for (const field of ['subject', 'grade', 'name']) {
      if (typeof row[field] !== 'string') return null;
      details[field] = row[field].trim();
      if (!details[field] || details[field].length > 60) return null;
    }
    const teacher = typeof row.teacher === 'string' ? row.teacher.trim() : '';
    if (row.teacher != null && (typeof row.teacher !== 'string' || teacher.length > 60)) return null;
    clean.push({ day: row.day, start: row.start, end, ...details, ...(teacher ? { teacher } : {}) });
  }
  return clean.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start) || a.name.localeCompare(b.name, 'ko'));
}

async function requestJson(request, limit) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return null;
  const body = await request.text();
  if (body.length > limit) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

async function monicaDirector(authorization) {
  const host = 'https://xnaxdqkfngmzciwdawvx.supabase.co';
  const headers = { authorization, apikey: 'sb_publishable_DHMjXRpOXJ4C2DaCa8vHpA_H0yWZZf2' };
  const user = await fetch(host + '/auth/v1/user', { headers, signal: AbortSignal.timeout(6000) });
  if (user.status === 401 || user.status === 403) return false;
  if (!user.ok) throw new Error('Monica identity service unavailable');
  const { id } = await user.json();
  if (!id) return false;
  const query = new URLSearchParams({ select: 'active,role', user_id: 'eq.' + id, limit: '1' });
  const response = await fetch(host + '/rest/v1/hanam_staff?' + query, {
    headers, signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw new Error('Monica staff service unavailable');
  const [staff] = await response.json();
  return staff?.active === true && staff.role === 'director';
}

async function handler(request) {
  const secret = process.env.SCHEDULE_ADMIN_SETUP_CODE ?? process.env.SCHEDULE_ADMIN_PASSWORD;
  const url = new URL(request.url);
  const requestedMonth = url.searchParams.get('month');
  try {
    if (requestedMonth !== null && !validMonth(requestedMonth)) {
      return json({ error: '연도와 월을 확인해 주세요.' }, 400);
    }
    if (request.method === 'GET' && !url.searchParams.has('edit')) {
      const currentMonth = currentSeoulMonth();
      const selected = selectMonth(await readSchedule(), requestedMonth ?? currentMonth);
      if (!selected.schedule && selected.month !== currentMonth) {
        return json({ error: '공개된 시간표가 없습니다.' }, 404);
      }
      const [year, monthNumber] = selected.month.split('-');
      const { rows, title, updatedAt } = selected.schedule ?? {
        rows: [], title: `${year}년 ${Number(monthNumber)}월 수업 시간표`, updatedAt: null
      };
      const publicRows = rows.map(({ day, start, end, subject, grade, name }) => ({
        day, start, end, subject, grade, name
      }));
      return json({ rows: publicRows, title, updatedAt, month: selected.month, availableMonths: selected.availableMonths, currentMonth });
    }

    if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'PUT') {
      return json({ error: '지원하지 않는 요청입니다.' }, 405);
    }
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) {
      return json({ error: '허용되지 않은 요청입니다.' }, 403);
    }

    const authorization = request.headers.get('authorization') ?? '';
    if (request.method !== 'POST' && /^Bearer eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(authorization)) {
      if (!await monicaDirector(authorization)) {
        return json({ error: '시간표 관리는 활성 원장 계정만 이용할 수 있습니다.' }, 403);
      }
    } else {
      if (!secret || !/^[A-Za-z0-9_-]{32,}$/.test(secret)) {
        return json({ error: '관리자 설정이 필요합니다.' }, 503);
      }
      const credentials = await readCredentials();
      if (request.method === 'POST') return await login(request, secret, credentials);
      if (!credentials || !validSession(request, secret + credentials.passwordHash)) {
        return json({ error: '관리자 로그인이 필요합니다.' }, 401);
      }
    }
    if (request.method === 'GET') {
      const current = await readSchedule();
      const { month, availableMonths, schedule } = selectMonth(current, requestedMonth);
      return json({ ...(schedule ?? { rows: [], title: '' }), month, availableMonths, version: current.version });
    }
    if (request.method !== 'PUT') return json({ error: '지원하지 않는 요청입니다.' }, 405);

    const data = await requestJson(request, 100_000);
    const rows = cleanRows(data?.rows);
    const title = data?.title ?? '';
    if (!rows || !validMonth(data?.month) || typeof title !== 'string' || !title.trim() || title.length > 60 ||
        (data.version !== null && typeof data.version !== 'string')) {
      return json({ error: '입력 내용을 확인해 주세요. 종료 시간은 시작 시간 이후여야 합니다.' }, 400);
    }
    const current = await readSchedule(true);
    if (data.version !== current.version) {
      return json({ error: '다른 곳에서 먼저 공개했습니다. 현재 공개본을 다시 불러와 주세요.' }, 409);
    }
    const updatedAt = new Date().toISOString();
    const schedule = { rows, title: title.trim(), updatedAt };
    const months = { ...publishedMonths(current), [data.month]: schedule };
    const availableMonths = Object.keys(months).sort().reverse();
    const body = JSON.stringify({ ...months[availableMonths[0]], months });
    await put(pathname, body, {
      access: 'private',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: Boolean(current.writeEtag),
      ...(current.writeEtag ? { ifMatch: current.writeEtag } : {})
    });
    return json({ ...schedule, month: data.month, availableMonths, version: hash(body).toString('hex') });
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError || /already exists/i.test(error?.message ?? '')) {
      return json({ error: '다른 곳에서 먼저 공개했습니다. 현재 공개본을 다시 불러와 주세요.' }, 409);
    }
    return json({ error: '시간표 저장소에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.' }, 503);
  }
}

export default { fetch: handler };
