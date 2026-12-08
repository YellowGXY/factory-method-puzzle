(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.LeaderboardService = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  /* =========================================================
     CONSTANTES DE CONFIGURACIÓN Y TRANSPORTE
     ========================================================= */
  const DEFAULT_ROOM_CODE = 'FMLAB-2026';
  const TOPIC_PREFIX = 'fm-lab-uide-prog4-v1-';
  const NTFY_HTTPS_BASE = 'https://ntfy.sh';
  const NTFY_WSS_BASE = 'wss://ntfy.sh';

  const CLIENT_ID_KEY = 'fm-lab-client-id-v1';
  const RUN_ID_KEY = 'fm-lab-run-id-v1';
  const CACHE_KEY_PREFIX = 'fm-lab-lb-cache-v1:';
  const BC_PREFIX = 'fm-lab-lb:';

  const TTL_MS = 12 * 60 * 60 * 1000; // 12h (alineado con retención de ntfy.sh)
  const MAX_ENTRIES = 200;
  const RECONCILE_DELAY_MS = 1500;
  const FALLBACK_POLL_MS = 15000;
  const WS_RECONNECT_BASE_MS = 1500;
  const WS_RECONNECT_MAX_MS = 30000;
  const REQUEST_TIMEOUT_MS = 8000;

  /* =========================================================
     ESTADO INTERNO DEL SERVICIO
     ========================================================= */
  const memoryStorage = new Map();
  const subscribers = new Set();

  let initialized = false;
  let destroyed = false;
  let currentRoomCode = DEFAULT_ROOM_CODE;
  let currentTopic = TOPIC_PREFIX + DEFAULT_ROOM_CODE.toLowerCase();
  let clientId = '';
  let runId = '';

  /** @type {Map<string, object>} */
  const entriesMap = new Map();
  let lastUpdatedAt = null;

  let status = {
    state: 'local-only',
    transport: 'local',
    error: null,
    lastEventAt: null
  };

  let ws = null;
  let bc = null;
  let connectionEpoch = 0;
  let wsFailures = 0;
  let rateLimitBackoffMs = 0;

  let wsReconnectTimer = null;
  let reconcileTimer = null;
  let fallbackPollTimer = null;
  let globalListenersBound = false;

  /* =========================================================
     UTILIDADES SEGURAS (STORAGE, IDS, VALIDACIÓN)
     ========================================================= */
  function getStorage(kind) {
    try {
      const target = root && root[kind];
      if (!target) return null;
      const probeKey = '__fm_probe__';
      target.setItem(probeKey, '1');
      target.removeItem(probeKey);
      return target;
    } catch (_) {
      return null;
    }
  }

  function safeReadStorage(kind, key) {
    const store = getStorage(kind);
    if (store) {
      try {
        return store.getItem(key);
      } catch (_) {
        // fallback a memoria
      }
    }
    return memoryStorage.has(`${kind}:${key}`) ? memoryStorage.get(`${kind}:${key}`) : null;
  }

  function safeWriteStorage(kind, key, value) {
    memoryStorage.set(`${kind}:${key}`, String(value));
    const store = getStorage(kind);
    if (store) {
      try {
        store.setItem(key, String(value));
      } catch (_) {
        // Ignora errores de cuota o modo privado
      }
    }
  }

  function generateId(prefix) {
    try {
      if (root && root.crypto && typeof root.crypto.randomUUID === 'function') {
        return `${prefix}-${root.crypto.randomUUID()}`;
      }
    } catch (_) {
      // fallback sin crypto.randomUUID
    }
    const ts = Date.now().toString(36);
    const randA = Math.random().toString(36).slice(2, 10);
    const randB = Math.random().toString(36).slice(2, 8);
    return `${prefix}-${ts}-${randA}${randB}`;
  }

  function clamp(value, min, max) {
    const num = Number(value);
    if (!Number.isFinite(num)) return min;
    return Math.min(max, Math.max(min, num));
  }

  function normalizeRoomCode(raw) {
    const str = String(raw == null ? '' : raw).trim();
    if (!str) return DEFAULT_ROOM_CODE;

    const normalized = str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)
      .replace(/-+$/g, '');

    return normalized || DEFAULT_ROOM_CODE;
  }

  function topicForRoom(roomCode) {
    return TOPIC_PREFIX + roomCode.toLowerCase();
  }

  function readRoomFromUrl() {
    try {
      if (root && root.location && typeof root.location.search === 'string') {
        const params = new URLSearchParams(root.location.search);
        const raw = params.get('room');
        if (raw && raw.trim()) {
          return normalizeRoomCode(raw);
        }
      }
    } catch (_) {
      // Entorno sin URLSearchParams o location
    }
    return null;
  }

  function sanitizeName(raw) {
    const cleaned = String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    return cleaned || 'Ingeniero/a de Software';
  }

  function ensureIdentity() {
    if (!clientId) {
      const savedClient = safeReadStorage('localStorage', CLIENT_ID_KEY);
      clientId = savedClient && savedClient.trim() ? savedClient.trim() : generateId('cli');
      safeWriteStorage('localStorage', CLIENT_ID_KEY, clientId);
    }

    if (!runId) {
      const savedRun = safeReadStorage('sessionStorage', RUN_ID_KEY);
      runId = savedRun && savedRun.trim() ? savedRun.trim() : generateId('run');
      safeWriteStorage('sessionStorage', RUN_ID_KEY, runId);
    }
  }

  function isOnline() {
    try {
      if (root && root.navigator && typeof root.navigator.onLine === 'boolean') {
        return root.navigator.onLine;
      }
    } catch (_) {
      // asumir en línea si no existe navigator
    }
    return true;
  }

  /* =========================================================
     FÓRMULA DE PUNTUACIÓN Y ORDENAMIENTO DETERMINÍSTICO
     ========================================================= */
  function normalizeMetrics(input) {
    const data = input || {};
    const challengesCompleted = clamp(Math.round(Number(data.challengesCompleted) || 0), 0, 3);
    const precisionPct = Math.round(clamp(Number(data.precisionPct) || 0, 0, 100) * 10) / 10;
    const factoriesTested = clamp(Math.round(Number(data.factoriesTested) || 0), 0, 3);
    const secRaw = Number(data.elapsedSec);
    const elapsedSec = Number.isFinite(secRaw) && secRaw >= 0 ? Math.round(secRaw) : 0;

    return { challengesCompleted, precisionPct, factoriesTested, elapsedSec };
  }

  function calculateScore(input) {
    const m = normalizeMetrics(input);
    const base = m.challengesCompleted * 150;
    const precision = Math.round(m.precisionPct * 3.5);
    const factories = m.factoriesTested * 40;
    const speed = Math.round(80 * Math.max(0, 1 - Math.max(0, m.elapsedSec - 30) / 300));
    const score = base + precision + factories + speed;

    return {
      score,
      breakdown: { base, precision, factories, speed }
    };
  }

  function compareEntries(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    if (b.precisionPct !== a.precisionPct) return b.precisionPct - a.precisionPct;
    if (b.factoriesTested !== a.factoriesTested) return b.factoriesTested - a.factoriesTested;
    if (a.elapsedSec !== b.elapsedSec) return a.elapsedSec - b.elapsedSec;
    if (a.submittedAt !== b.submittedAt) return a.submittedAt - b.submittedAt;
    return a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0;
  }

  function buildWirePayload(record) {
    return {
      t: 'fm-score',
      v: 1,
      runId: record.runId,
      clientId: record.clientId,
      name: record.studentName,
      ch: record.challengesCompleted,
      pr: record.precisionPct,
      fa: record.factoriesTested,
      sec: record.elapsedSec,
      ts: record.submittedAt
    };
  }

  function parseWirePayload(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.t !== 'fm-score' || raw.v !== 1) return null;

    const entryRunId = String(raw.runId || '').trim().slice(0, 80);
    if (!entryRunId) return null;

    const entryClientId = String(raw.clientId || '').trim().slice(0, 80) || entryRunId;
    const tsRaw = Number(raw.ts);
    const submittedAt = Number.isFinite(tsRaw) && tsRaw > 0 ? Math.round(tsRaw) : Date.now();

    if (Date.now() - submittedAt > TTL_MS) {
      return null;
    }

    const metrics = normalizeMetrics({
      challengesCompleted: raw.ch,
      precisionPct: raw.pr,
      factoriesTested: raw.fa,
      elapsedSec: raw.sec
    });
    const { score } = calculateScore(metrics);

    return {
      runId: entryRunId,
      clientId: entryClientId,
      studentName: sanitizeName(raw.name),
      challengesCompleted: metrics.challengesCompleted,
      precisionPct: metrics.precisionPct,
      factoriesTested: metrics.factoriesTested,
      elapsedSec: metrics.elapsedSec,
      score,
      submittedAt
    };
  }

  /* =========================================================
     ALMACÉN LOCAL, CACHE Y SINCRONIZACIÓN EN MEMORIA
     ========================================================= */
  function pruneExpiredAndOverflow() {
    const now = Date.now();
    for (const [key, item] of entriesMap.entries()) {
      if (now - item.submittedAt > TTL_MS) {
        entriesMap.delete(key);
      }
    }

    if (entriesMap.size <= MAX_ENTRIES) return;

    const sorted = Array.from(entriesMap.values()).sort(compareEntries);
    const keep = new Set(sorted.slice(0, MAX_ENTRIES).map((item) => item.runId));
    if (runId && entriesMap.has(runId)) {
      keep.add(runId);
    }

    for (const key of entriesMap.keys()) {
      if (!keep.has(key)) {
        entriesMap.delete(key);
      }
    }
  }

  function upsertRecord(record) {
    if (!record || !record.runId) return false;
    const existing = entriesMap.get(record.runId);

    if (existing) {
      if (record.submittedAt < existing.submittedAt) {
        return false;
      }
      if (record.submittedAt === existing.submittedAt) {
        const isIdentical =
          existing.score === record.score &&
          existing.challengesCompleted === record.challengesCompleted &&
          existing.precisionPct === record.precisionPct &&
          existing.factoriesTested === record.factoriesTested &&
          existing.elapsedSec === record.elapsedSec &&
          existing.studentName === record.studentName;
        if (isIdentical) {
          return false;
        }
        if (record.score < existing.score) {
          return false;
        }
      }
    }

    entriesMap.set(record.runId, record);
    pruneExpiredAndOverflow();
    lastUpdatedAt = Date.now();
    return true;
  }

  function ingestWirePayload(raw) {
    const record = parseWirePayload(raw);
    if (!record) return false;
    return upsertRecord(record);
  }

  function saveRoomCache() {
    pruneExpiredAndOverflow();
    const payloads = Array.from(entriesMap.values())
      .sort(compareEntries)
      .slice(0, MAX_ENTRIES)
      .map(buildWirePayload);

    const blob = JSON.stringify({
      updatedAt: Date.now(),
      entries: payloads
    });
    safeWriteStorage('localStorage', CACHE_KEY_PREFIX + currentTopic, blob);
  }

  function loadRoomCache(topic) {
    entriesMap.clear();
    const raw = safeReadStorage('localStorage', CACHE_KEY_PREFIX + topic);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.entries)
          ? parsed.entries
          : [];
      let loaded = false;
      for (const item of list) {
        if (ingestWirePayload(item)) {
          loaded = true;
        }
      }
      if (loaded) {
        lastUpdatedAt = Date.now();
      }
    } catch (_) {
      // Cache corrupta: ignorar limpiamente
    }
  }

  function buildSortedEntries() {
    pruneExpiredAndOverflow();
    const sorted = Array.from(entriesMap.values()).sort(compareEntries);
    return sorted.map((item, idx) => ({
      runId: item.runId,
      clientId: item.clientId,
      studentName: item.studentName,
      challengesCompleted: item.challengesCompleted,
      precisionPct: item.precisionPct,
      factoriesTested: item.factoriesTested,
      elapsedSec: item.elapsedSec,
      score: item.score,
      rank: idx + 1,
      submittedAt: item.submittedAt,
      isMe: item.runId === runId
    }));
  }

  function getConnectionStatus() {
    return {
      state: status.state,
      transport: status.transport,
      error: status.error,
      lastEventAt: status.lastEventAt
    };
  }

  function getSnapshot() {
    const entries = buildSortedEntries();
    const myEntry = entries.find((entry) => entry.isMe) || null;
    return {
      roomCode: currentRoomCode,
      topic: currentTopic,
      entries,
      myEntry,
      myRank: myEntry ? myEntry.rank : null,
      status: getConnectionStatus(),
      lastUpdatedAt
    };
  }

  function notifySubscribers() {
    if (subscribers.size === 0) return;
    const snapshot = getSnapshot();
    const conn = snapshot.status;
    subscribers.forEach((listener) => {
      try {
        listener(snapshot, conn);
      } catch (_) {
        // Proteger el ciclo de notificación frente a errores en callbacks externos
      }
    });
  }

  function setStatus(nextState, nextTransport, nextError) {
    const errVal = nextError || null;
    const changed =
      status.state !== nextState ||
      status.transport !== nextTransport ||
      status.error !== errVal;

    status = {
      state: nextState,
      transport: nextTransport,
      error: errVal,
      lastEventAt: status.lastEventAt
    };

    if (changed) {
      notifySubscribers();
    }
  }

  /* =========================================================
     BROADCASTCHANNEL + EVENTO STORAGE (SINCRONIZACIÓN LOCAL)
     ========================================================= */
  function openBroadcastChannel(topic, epoch) {
    closeBroadcastChannel();
    const BC = root && root.BroadcastChannel;
    if (typeof BC !== 'function') return;

    try {
      const channel = new BC(BC_PREFIX + topic);
      channel.onmessage = function (event) {
        if (destroyed || epoch !== connectionEpoch) return;
        const msg = event && event.data;
        if (!msg || msg.type !== 'upsert' || msg.topic !== currentTopic) return;
        if (ingestWirePayload(msg.payload)) {
          status.lastEventAt = Date.now();
          saveRoomCache();
          notifySubscribers();
        }
      };
      bc = channel;
    } catch (_) {
      bc = null;
    }
  }

  function closeBroadcastChannel() {
    if (bc) {
      try {
        bc.close();
      } catch (_) {
        // noop
      }
      bc = null;
    }
  }

  function broadcastLocalUpsert(payload) {
    if (!bc) return;
    try {
      bc.postMessage({
        type: 'upsert',
        topic: currentTopic,
        payload
      });
    } catch (_) {
      // noop
    }
  }

  function handleStorageEvent(event) {
    if (destroyed || !initialized) return;
    if (!event || event.key !== CACHE_KEY_PREFIX + currentTopic || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      const list = parsed && Array.isArray(parsed.entries) ? parsed.entries : [];
      let changed = false;
      for (const item of list) {
        if (ingestWirePayload(item)) {
          changed = true;
        }
      }
      if (changed) {
        status.lastEventAt = Date.now();
        notifySubscribers();
      }
    } catch (_) {
      // noop
    }
  }

  function handleOnlineEvent() {
    if (destroyed || !initialized) return;
    wsFailures = 0;
    rateLimitBackoffMs = 0;
    reconnectNow();
  }

  function handleOfflineEvent() {
    if (destroyed || !initialized) return;
    clearTransportTimers();
    closeWebSocket();
    setStatus('local-only', 'local', 'Sin conexión a internet');
  }

  function bindGlobalListeners() {
    if (globalListenersBound || !root || typeof root.addEventListener !== 'function') return;
    root.addEventListener('storage', handleStorageEvent);
    root.addEventListener('online', handleOnlineEvent);
    root.addEventListener('offline', handleOfflineEvent);
    globalListenersBound = true;
  }

  function unbindGlobalListeners() {
    if (!globalListenersBound || !root || typeof root.removeEventListener !== 'function') return;
    root.removeEventListener('storage', handleStorageEvent);
    root.removeEventListener('online', handleOnlineEvent);
    root.removeEventListener('offline', handleOfflineEvent);
    globalListenersBound = false;
  }

  /* =========================================================
     TRANSPORTE REMOTO (WSS + JSON POLL FALLBACK EN NTFY.SH)
     ========================================================= */
  function clearTransportTimers() {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    if (reconcileTimer) {
      clearTimeout(reconcileTimer);
      reconcileTimer = null;
    }
    if (fallbackPollTimer) {
      clearTimeout(fallbackPollTimer);
      fallbackPollTimer = null;
    }
  }

  function closeWebSocket() {
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === 0 || ws.readyState === 1) {
          ws.close();
        }
      } catch (_) {
        // noop
      }
      ws = null;
    }
  }

  function parseNtfyMessageText(text) {
    if (!text || typeof text !== 'string') return false;
    try {
      const payload = JSON.parse(text);
      return ingestWirePayload(payload);
    } catch (_) {
      return false;
    }
  }

  async function fetchWithTimeout(url, options) {
    const fetchFn = root && root.fetch;
    if (typeof fetchFn !== 'function') {
      throw new Error('fetch_unavailable');
    }

    const AbortCtrl = root && root.AbortController;
    if (typeof AbortCtrl !== 'function') {
      return fetchFn(url, options);
    }

    const controller = new AbortCtrl();
    const timer = setTimeout(() => {
      try {
        controller.abort();
      } catch (_) {
        // noop
      }
    }, REQUEST_TIMEOUT_MS);

    try {
      return await fetchFn(url, Object.assign({}, options, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function pollHistory(epoch, options) {
    const opts = options || {};
    const isManual = Boolean(opts.manual);

    if (destroyed || epoch !== connectionEpoch) {
      return buildSortedEntries();
    }

    if (!isOnline()) {
      setStatus('local-only', 'local', 'Sin conexión a internet');
      return buildSortedEntries();
    }

    const url = `${NTFY_HTTPS_BASE}/${encodeURIComponent(currentTopic)}/json?poll=1&since=all`;

    try {
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        cache: 'no-store'
      });

      if (destroyed || epoch !== connectionEpoch) {
        return buildSortedEntries();
      }

      if (res.status === 429) {
        const retryHeader = res.headers && typeof res.headers.get === 'function'
          ? Number(res.headers.get('Retry-After'))
          : NaN;
        const headerMs = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader * 1000 : 0;
        rateLimitBackoffMs = Math.max(
          headerMs,
          rateLimitBackoffMs ? Math.min(120000, rateLimitBackoffMs * 2) : 30000
        );
        if (!ws || ws.readyState !== 1) {
          setStatus('reconnecting', 'local', 'Límite temporal de red (429)');
        }
        return buildSortedEntries();
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      rateLimitBackoffMs = 0;
      const bodyText = await res.text();
      if (destroyed || epoch !== connectionEpoch) {
        return buildSortedEntries();
      }

      const lines = bodyText.split(/\r?\n/);
      let changed = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const frame = JSON.parse(trimmed);
          if (frame && frame.event === 'message' && frame.message) {
            if (parseNtfyMessageText(frame.message)) {
              changed = true;
            }
          }
        } catch (_) {
          // Ignorar líneas NDJSON no válidas
        }
      }

      status.lastEventAt = Date.now();
      if (changed) {
        saveRoomCache();
      }

      if (!ws || ws.readyState !== 1) {
        const hasWsSupport = Boolean(root && typeof root.WebSocket === 'function');
        if (!hasWsSupport || isManual) {
          setStatus(hasWsSupport ? 'reconnecting' : 'live', 'poll', null);
        }
      }

      if (changed) {
        notifySubscribers();
      }

      return buildSortedEntries();
    } catch (err) {
      if (destroyed || epoch !== connectionEpoch) {
        return buildSortedEntries();
      }
      if (!ws || ws.readyState !== 1) {
        const msg = err && err.message ? err.message : 'Error de red';
        setStatus(wsFailures >= 3 ? 'local-only' : 'reconnecting', 'local', msg);
      }
      return buildSortedEntries();
    }
  }

  function scheduleFallbackPoll(epoch) {
    if (fallbackPollTimer) {
      clearTimeout(fallbackPollTimer);
      fallbackPollTimer = null;
    }
    if (destroyed || epoch !== connectionEpoch || !isOnline()) return;
    if (ws && ws.readyState === 1) return;

    const delay = Math.max(FALLBACK_POLL_MS, rateLimitBackoffMs || 0);
    fallbackPollTimer = setTimeout(async () => {
      if (destroyed || epoch !== connectionEpoch) return;
      if (ws && ws.readyState === 1) return;
      await pollHistory(epoch, { manual: false });
      scheduleFallbackPoll(epoch);
    }, delay);
  }

  function scheduleWsReconnect(epoch) {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    if (destroyed || epoch !== connectionEpoch || !isOnline()) return;

    const exp = Math.min(
      WS_RECONNECT_MAX_MS,
      WS_RECONNECT_BASE_MS * Math.pow(2, Math.max(0, wsFailures - 1))
    );
    const jitter = Math.floor(Math.random() * 500);
    const delay = Math.max(exp + jitter, rateLimitBackoffMs || 0);

    wsReconnectTimer = setTimeout(() => {
      if (destroyed || epoch !== connectionEpoch) return;
      openWebSocket(epoch);
    }, delay);
  }

  function openWebSocket(epoch) {
    if (destroyed || epoch !== connectionEpoch) return;
    closeWebSocket();

    if (!isOnline()) {
      setStatus('local-only', 'local', 'Sin conexión a internet');
      return;
    }

    const WS = root && root.WebSocket;
    if (typeof WS !== 'function') {
      // Entorno sin WebSocket: usar polling HTTPS
      setStatus('connecting', 'poll', null);
      pollHistory(epoch, { manual: false }).then(() => {
        scheduleFallbackPoll(epoch);
      });
      return;
    }

    const wsUrl = `${NTFY_WSS_BASE}/${encodeURIComponent(currentTopic)}/ws?since=all`;
    setStatus(wsFailures > 0 ? 'reconnecting' : 'connecting', 'wss', null);

    let socket;
    try {
      socket = new WS(wsUrl);
    } catch (err) {
      wsFailures += 1;
      setStatus(
        wsFailures >= 3 ? 'local-only' : 'reconnecting',
        'local',
        err && err.message ? err.message : 'No se pudo abrir WebSocket'
      );
      scheduleFallbackPoll(epoch);
      scheduleWsReconnect(epoch);
      return;
    }

    ws = socket;

    socket.onopen = function () {
      if (destroyed || epoch !== connectionEpoch || ws !== socket) return;
      wsFailures = 0;
      rateLimitBackoffMs = 0;
      if (fallbackPollTimer) {
        clearTimeout(fallbackPollTimer);
        fallbackPollTimer = null;
      }
      setStatus('live', 'wss', null);

      // Reconciliación única tras ~1.5s por el flush asíncrono de ntfy
      if (reconcileTimer) clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => {
        if (destroyed || epoch !== connectionEpoch) return;
        pollHistory(epoch, { manual: false });
      }, RECONCILE_DELAY_MS);
    };

    socket.onmessage = function (event) {
      if (destroyed || epoch !== connectionEpoch || ws !== socket) return;
      let frame;
      try {
        frame = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      if (!frame || typeof frame !== 'object') return;

      if (frame.event === 'open') {
        status.lastEventAt = Date.now();
        setStatus('live', 'wss', null);
        return;
      }

      if (frame.event === 'keepalive') {
        status.lastEventAt = Date.now();
        return;
      }

      if (frame.event === 'message' && frame.message) {
        status.lastEventAt = Date.now();
        if (parseNtfyMessageText(frame.message)) {
          saveRoomCache();
          notifySubscribers();
        }
      }
    };

    socket.onerror = function () {
      if (destroyed || epoch !== connectionEpoch || ws !== socket) return;
      // El detalle y reintento se gestionan en onclose
    };

    socket.onclose = function () {
      if (ws === socket) {
        ws = null;
      }
      if (destroyed || epoch !== connectionEpoch) return;

      if (!isOnline()) {
        setStatus('local-only', 'local', 'Sin conexión a internet');
        return;
      }

      wsFailures += 1;
      setStatus(
        wsFailures >= 3 ? 'local-only' : 'reconnecting',
        'local',
        wsFailures >= 3
          ? 'Modo local activo (reintentando conexión en vivo)'
          : 'Reconectando al canal en vivo…'
      );
      scheduleFallbackPoll(epoch);
      scheduleWsReconnect(epoch);
    };
  }

  function connectRoom() {
    connectionEpoch += 1;
    const epoch = connectionEpoch;
    wsFailures = 0;
    clearTransportTimers();
    closeWebSocket();

    loadRoomCache(currentTopic);
    openBroadcastChannel(currentTopic, epoch);
    notifySubscribers();
    openWebSocket(epoch);
  }

  function reconnectNow() {
    if (destroyed || !initialized) return;
    connectionEpoch += 1;
    const epoch = connectionEpoch;
    clearTransportTimers();
    closeWebSocket();
    openWebSocket(epoch);
  }

  /* =========================================================
     API PÚBLICA: window.LeaderboardService
     ========================================================= */
  async function init(options) {
    const opts = options || {};
    destroyed = false;
    ensureIdentity();
    bindGlobalListeners();

    const targetRoom = opts.roomCode
      ? normalizeRoomCode(opts.roomCode)
      : readRoomFromUrl() || currentRoomCode || DEFAULT_ROOM_CODE;

    if (initialized && targetRoom === currentRoomCode) {
      return;
    }

    currentRoomCode = targetRoom;
    currentTopic = topicForRoom(currentRoomCode);
    initialized = true;

    connectRoom();
  }

  async function setRoom(roomCode) {
    ensureIdentity();
    bindGlobalListeners();
    const nextRoom = normalizeRoomCode(roomCode);

    if (initialized && !destroyed && nextRoom === currentRoomCode) {
      return getRoom();
    }

    destroyed = false;
    initialized = true;
    currentRoomCode = nextRoom;
    currentTopic = topicForRoom(currentRoomCode);
    connectRoom();

    return getRoom();
  }

  function getRoom() {
    return {
      roomCode: currentRoomCode,
      topic: currentTopic
    };
  }

  async function refresh() {
    if (!initialized || destroyed) {
      await init();
    }
    return pollHistory(connectionEpoch, { manual: true });
  }

  function destroy() {
    destroyed = true;
    initialized = false;
    connectionEpoch += 1;
    clearTransportTimers();
    closeWebSocket();
    closeBroadcastChannel();
    unbindGlobalListeners();
    subscribers.clear();
  }

  function getClientId() {
    ensureIdentity();
    return clientId;
  }

  function getRunId() {
    ensureIdentity();
    return runId;
  }

  function resetRunId() {
    ensureIdentity();
    runId = generateId('run');
    safeWriteStorage('sessionStorage', RUN_ID_KEY, runId);
    notifySubscribers();
    return runId;
  }

  async function submitScore(payload) {
    if (!initialized || destroyed) {
      await init();
    }
    ensureIdentity();

    const input = payload || {};
    const effectiveRunId =
      input.runId && String(input.runId).trim()
        ? String(input.runId).trim().slice(0, 80)
        : runId;

    const metrics = normalizeMetrics({
      challengesCompleted: input.challengesCompleted,
      precisionPct: input.precisionPct,
      factoriesTested: input.factoriesTested,
      elapsedSec: input.elapsedSec
    });
    const { score } = calculateScore(metrics);
    const now = Date.now();

    const record = {
      runId: effectiveRunId,
      clientId,
      studentName: sanitizeName(input.studentName),
      challengesCompleted: metrics.challengesCompleted,
      precisionPct: metrics.precisionPct,
      factoriesTested: metrics.factoriesTested,
      elapsedSec: metrics.elapsedSec,
      score,
      submittedAt: now
    };

    const wirePayload = buildWirePayload(record);

    // 1. Actualización optimista local + caché + BroadcastChannel
    upsertRecord(record);
    saveRoomCache();
    broadcastLocalUpsert(wirePayload);
    notifySubscribers();

    const getEntry = () => {
      const entries = buildSortedEntries();
      return (
        entries.find((item) => item.runId === effectiveRunId) || {
          runId: record.runId,
          clientId: record.clientId,
          studentName: record.studentName,
          challengesCompleted: record.challengesCompleted,
          precisionPct: record.precisionPct,
          factoriesTested: record.factoriesTested,
          elapsedSec: record.elapsedSec,
          score: record.score,
          rank: 1,
          submittedAt: record.submittedAt,
          isMe: record.runId === runId
        }
      );
    };

    if (!isOnline()) {
      return {
        ok: true,
        synced: false,
        entry: getEntry(),
        error: 'Sin conexión: guardado localmente'
      };
    }

    // 2. Publicación remota en ntfy.sh (HTTPS POST sin preflight)
    const postUrl = `${NTFY_HTTPS_BASE}/${encodeURIComponent(currentTopic)}`;
    try {
      const res = await fetchWithTimeout(postUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=UTF-8'
        },
        body: JSON.stringify(wirePayload)
      });

      if (!res.ok) {
        const errMsg = `HTTP ${res.status}`;
        return {
          ok: true,
          synced: false,
          entry: getEntry(),
          error: errMsg
        };
      }

      status.lastEventAt = Date.now();
      return {
        ok: true,
        synced: true,
        entry: getEntry()
      };
    } catch (err) {
      return {
        ok: true,
        synced: false,
        entry: getEntry(),
        error: err && err.message ? err.message : 'Error al sincronizar en red'
      };
    }
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      return function noop() {};
    }

    subscribers.add(listener);
    try {
      const snapshot = getSnapshot();
      listener(snapshot, snapshot.status);
    } catch (_) {
      // noop
    }

    return function unsubscribe() {
      subscribers.delete(listener);
    };
  }

  return {
    init,
    setRoom,
    getRoom,
    normalizeRoomCode,
    refresh,
    destroy,
    getClientId,
    getRunId,
    resetRunId,
    calculateScore,
    submitScore,
    getSnapshot,
    getConnectionStatus,
    subscribe
  };
});
