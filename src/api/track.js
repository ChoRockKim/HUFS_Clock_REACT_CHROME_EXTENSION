// 사용 통계 이벤트 전송 — hufs-clock-api의 /api/track 프록시를 거쳐 GA4로 간다.
// 익명 client_id(UUID)만 보내고, 이름·학번·북마크 URL 같은 개인 정보는 절대 넣지 않는다.
// 실패해도 화면에는 아무 영향이 없도록 모든 에러를 삼킨다.

const TRACK_URL = 'https://hufs-clock-api.vercel.app/api/track';
const CID_KEY = 'hufs-clock-cid';
const SESSION_KEY = 'hufs-clock-session';
const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // GA4 기본 세션 타임아웃과 동일

const hasChromeStorage = () => typeof chrome !== 'undefined' && !!chrome.storage?.local;

async function readKey(key) {
  if (hasChromeStorage()) return (await chrome.storage.local.get(key))[key] ?? null;
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : null;
}

async function writeKey(key, value) {
  if (hasChromeStorage()) return chrome.storage.local.set({ [key]: value });
  localStorage.setItem(key, JSON.stringify(value));
}

async function getClientId() {
  let cid = await readKey(CID_KEY);
  if (!cid) {
    cid = crypto.randomUUID();
    await writeKey(CID_KEY, cid);
  }
  return cid;
}

// 마지막 이벤트 후 30분이 지나면 새 세션
async function getSessionId() {
  const now = Date.now();
  const saved = await readKey(SESSION_KEY);
  const id = saved && now - saved.last < SESSION_TIMEOUT_MS ? saved.id : Math.floor(now / 1000);
  await writeKey(SESSION_KEY, { id, last: now });
  return id;
}

function getVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return 'dev';
  }
}

export async function track(name, params = {}) {
  try {
    // 로컬 개발 중에는 실제 통계를 오염시키지 않도록 보내지 않는다
    if (import.meta.env.DEV) {
      console.debug('[track]', name, params);
      return;
    }
    const [client_id, session_id] = await Promise.all([getClientId(), getSessionId()]);
    await fetch(TRACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        client_id,
        session_id,
        events: [{ name, params: { app_version: getVersion(), ...params } }],
      }),
    });
  } catch {
    // 오프라인 등 — 무시
  }
}

export default track;
