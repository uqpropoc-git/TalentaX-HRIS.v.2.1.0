/**
 * ============================================================================
 * SOLUTION X802 -> TALENTAX GAS BRIDGE (Node.js 18+)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');

const BRIDGE_CONFIG = {
  GAS_WEBAPP_URL: 'https://script.google.com/macros/s/AKfycbwQ_XQWQE3im076hvzzNUJ3cA83MwWTeUvzckrRPQXkxIZDv1DF8_hcMaA0oXzKPpnT/exec',
  BRIDGE_SECRET_KEY: 'Anonymous@()1980',
  DEVICE_NAME: 'Solution X802 - Gate Utama',
  STATE_FILE: path.join(__dirname, '.x802_bridge_state.json'),
  POLL_INTERVAL_MS: 30000,

  // Opsional: isi jika konektor lokal Solution X802 menyediakan HTTP endpoint JSON
  LOCAL_CONNECTOR_URL: '',

  // Opsional: isi jika konektor lokal menulis log ke file .json atau .csv
  LOCAL_LOG_FILE: ''
};

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

/**
 * Menormalkan berbagai format timestamp menjadi 'YYYY-MM-DD HH:mm:ss'
 * agar perbandingan checkpoint dan pengurutan kronologis selalu akurat.
 */
function normalizeTimestamp(input) {
  if (!input) return '';
  if (input instanceof Date && !isNaN(input.getTime())) {
    return (
      input.getFullYear() +
      '-' +
      pad2(input.getMonth() + 1) +
      '-' +
      pad2(input.getDate()) +
      ' ' +
      pad2(input.getHours()) +
      ':' +
      pad2(input.getMinutes()) +
      ':' +
      pad2(input.getSeconds())
    );
  }

  const raw = String(input).trim();
  if (!raw) return '';

  const m = raw.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/
  );
  if (m) {
    return (
      m[1] +
      '-' +
      pad2(Number(m[2])) +
      '-' +
      pad2(Number(m[3])) +
      ' ' +
      pad2(Number(m[4])) +
      ':' +
      pad2(Number(m[5])) +
      ':' +
      pad2(Number(m[6] || 0))
    );
  }

  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    return normalizeTimestamp(parsed);
  }
  return '';
}

function normalizePunchType(rawPunch) {
  const val = String(rawPunch === undefined || rawPunch === null ? '' : rawPunch)
    .trim()
    .toLowerCase();
  if (!val) return '';
  if (['in', 'masuk', '0', 'checkin', 'check_in', 'clock_in', 'i'].includes(val)) {
    return 'in';
  }
  if (['out', 'pulang', '1', 'checkout', 'check_out', 'clock_out', 'o'].includes(val)) {
    return 'out';
  }
  return val;
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if ((ch === ',' || ch === ';') && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function loadLastCheckpoint() {
  try {
    if (fs.existsSync(BRIDGE_CONFIG.STATE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(BRIDGE_CONFIG.STATE_FILE, 'utf8'));
      const norm = normalizeTimestamp(raw.lastTimestamp);
      if (norm) return norm;
    }
  } catch (e) {}
  return '1970-01-01 00:00:00';
}

function saveLastCheckpoint(ts) {
  const cleanTs = normalizeTimestamp(ts);
  if (!cleanTs) return;
  fs.writeFileSync(
    BRIDGE_CONFIG.STATE_FILE,
    JSON.stringify(
      {
        lastTimestamp: cleanTs,
        deviceName: BRIDGE_CONFIG.DEVICE_NAME,
        updatedAt: new Date().toISOString()
      },
      null,
      2
    )
  );
}

/**
 * Mengambil log dari konektor Solution X802 (HTTP endpoint lokal atau file JSON/CSV).
 * Kembalikan array objek:
 * { pin: 'EMP001', timestamp: '2026-12-17 07:58:00', punch_type: 'in' | 'out' | '' }
 */
async function fetchLogsFromSolutionX802(sinceTimestamp) {
  if (BRIDGE_CONFIG.LOCAL_CONNECTOR_URL) {
    const sep = BRIDGE_CONFIG.LOCAL_CONNECTOR_URL.includes('?') ? '&' : '?';
    const url = `${BRIDGE_CONFIG.LOCAL_CONNECTOR_URL}${sep}since=${encodeURIComponent(sinceTimestamp)}`;
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} dari konektor lokal X802`);
    }
    const data = await resp.json();
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.logs)) return data.logs;
    return [];
  }

  if (BRIDGE_CONFIG.LOCAL_LOG_FILE && fs.existsSync(BRIDGE_CONFIG.LOCAL_LOG_FILE)) {
    const content = fs.readFileSync(BRIDGE_CONFIG.LOCAL_LOG_FILE, 'utf8').trim();
    if (!content) return [];

    if (BRIDGE_CONFIG.LOCAL_LOG_FILE.toLowerCase().endsWith('.json')) {
      const parsed = JSON.parse(content);
      return Array.isArray(parsed) ? parsed : (Array.isArray(parsed.logs) ? parsed.logs : []);
    }

    const lines = content.split(/\r?\n/).filter(Boolean);
    if (lines.length === 0) return [];
    const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
    const hasHeader = firstCols.includes('pin') || firstCols.includes('user_id') || firstCols.includes('timestamp');
    const dataLines = hasHeader ? lines.slice(1) : lines;

    return dataLines.map((line) => {
      const cols = parseCsvLine(line);
      return {
        pin: cols[0] || '',
        timestamp: cols[1] || '',
        punch_type: cols[2] || '',
        shift: cols[3] || '',
        device_name: cols[4] || BRIDGE_CONFIG.DEVICE_NAME
      };
    });
  }

  return [];
}

async function sendLogsToGas(logs) {
  const payload = {
    action: 'bridgeFingerprintSync',
    bridge_key: BRIDGE_CONFIG.BRIDGE_SECRET_KEY,
    device_name: BRIDGE_CONFIG.DEVICE_NAME,
    logs: logs.map((row) => {
      const pinOrId = String(row.pin || row.user_id || '').trim();
      return {
        pin: pinOrId,
        user_id: String(row.user_id || row.pin || '').trim(),
        timestamp: row.normalizedTimestamp,
        punch_type: normalizePunchType(row.punch_type || row.status || ''),
        shift: String(row.shift || '').trim(),
        device_name: String(row.device_name || BRIDGE_CONFIG.DEVICE_NAME).trim()
      };
    })
  };

  const response = await fetch(BRIDGE_CONFIG.GAS_WEBAPP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} dari GAS`);
  }

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error('Respons GAS bukan JSON valid');
  }

  if (!json.success) {
    throw new Error(json.message || 'GAS mengembalikan success: false');
  }
  return json.data;
}

async function runSyncOnce() {
  const lastTs = loadLastCheckpoint();
  const rawLogs = await fetchLogsFromSolutionX802(lastTs);

  const newLogs = (Array.isArray(rawLogs) ? rawLogs : [])
    .map((row) => {
      const normTs = normalizeTimestamp(row && row.timestamp);
      const pinOrId = String((row && (row.pin || row.user_id)) || '').trim();
      return {
        raw: row,
        pinOrId: pinOrId,
        normalizedTimestamp: normTs
      };
    })
    .filter((entry) => entry.pinOrId && entry.normalizedTimestamp && entry.normalizedTimestamp > lastTs)
    .sort((a, b) => a.normalizedTimestamp.localeCompare(b.normalizedTimestamp))
    .map((entry) => Object.assign({}, entry.raw, { normalizedTimestamp: entry.normalizedTimestamp }));

  if (newLogs.length === 0) {
    return;
  }

  const syncData = await sendLogsToGas(newLogs);
  const maxTs = newLogs[newLogs.length - 1].normalizedTimestamp;
  saveLastCheckpoint(maxTs);
  console.log(`[${new Date().toISOString()}] Terkirim ${newLogs.length} log. Checkpoint: ${maxTs}`, syncData);
}

async function startBridgeLoop() {
  console.log('Memulai Solution X802 -> TalentaX GAS Bridge...');
  while (true) {
    try {
      await runSyncOnce();
    } catch (err) {
      console.error('[Bridge Error]', err.message || err);
    }
    await new Promise((r) => setTimeout(r, BRIDGE_CONFIG.POLL_INTERVAL_MS));
  }
}

if (require.main === module) {
  startBridgeLoop();
}