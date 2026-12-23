import { Timestamp, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  DISPLAY_NAME_MAX_LENGTH,
  USAGE_LOG_DETAIL_MAX_LENGTH,
  USAGE_LOG_UA_MAX_LENGTH,
  auth,
  db,
  normalizeEmail,
} from '../firebase';

export type UsageAction =
  | 'login'
  | 'open_module'
  | 'export_word'
  | 'export_pdf'
  | 'export_csv'
  | 'export_manual'
  | 'save_record';

export type UsageModuleId =
  | 'portal'
  | 'seismic'
  | 'wind'
  | 'frame'
  | 'fem3d'
  | 'dynamics'
  | 'shearwall'
  | 'steel'
  | 'pipe'
  | 'postcad';

export interface UsageLogDoc {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  action: UsageAction;
  moduleId: UsageModuleId;
  detail: string;
  userAgent: string;
  createdAt?: Timestamp | null;
}

export const USAGE_ACTION_LABELS: Record<UsageAction, string> = {
  login: '登入系統',
  open_module: '開啟模組',
  export_word: '匯出 Word',
  export_pdf: '匯出 PDF',
  export_csv: '匯出 CSV',
  export_manual: '匯出說明書',
  save_record: '儲存專案',
};

export const USAGE_MODULE_LABELS: Record<UsageModuleId, string> = {
  portal: '系統首頁',
  seismic: '耐震反應譜',
  wind: '耐風設計',
  frame: '平面結構學',
  fem3d: '3D 有限元素',
  dynamics: '結構動力學',
  shearwall: '剪力牆與深樑',
  steel: '鋼構造與接頭',
  pipe: '埋地鋼管變形',
  postcad: '配筋後處理 CAD',
};

function getDeviceSummary(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /Macintosh|Mac OS X/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Other OS';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return `${os} · ${browser}`.slice(0, USAGE_LOG_UA_MAX_LENGTH);
}

function generateLogId(): string {
  const rand = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0');
  return `log_${Date.now()}_${rand}`;
}

export interface LogUsageEventParams {
  action: UsageAction;
  moduleId: UsageModuleId;
  detail?: string;
}

/**
 * Fire-and-forget usage logger to Firestore `/usage_logs/{logId}`.
 * Never throws so offline PWA or un-deployed rules never disrupt user workflows.
 */
export async function logUsageEvent({
  action,
  moduleId,
  detail = '',
}: LogUsageEventParams): Promise<void> {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified || !currentUser.email) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }

    const email = normalizeEmail(currentUser.email);
    const displayName = (currentUser.displayName || '').trim().slice(0, DISPLAY_NAME_MAX_LENGTH);
    const cleanDetail = detail.trim().slice(0, USAGE_LOG_DETAIL_MAX_LENGTH);
    const logId = generateLogId();

    await setDoc(doc(db, 'usage_logs', logId), {
      uid: currentUser.uid,
      email,
      displayName,
      action,
      moduleId,
      detail: cleanDetail,
      userAgent: getDeviceSummary(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal: do not disrupt user workflow if offline or rules not yet deployed
    console.debug('[usageLogger] skipped:', err instanceof Error ? err.message : err);
  }
}

/** Logs a `login` event at most once per browser tab session per user UID. */
export function logSessionLoginOnce(uid: string): void {
  if (!uid) return;
  const key = `tw_usage_login_logged_${uid}`;
  try {
    if (sessionStorage.getItem(key) === '1') return;
    sessionStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
  void logUsageEvent({
    action: 'login',
    moduleId: 'portal',
    detail: '進入工程計算平台',
  });
}

export function formatUsageTimestamp(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  const d = ts.toDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function exportUsageLogsCsv(logs: UsageLogDoc[]): void {
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['時間', '姓名', 'Email', '模組', '動作', '詳細說明', '裝置環境'];
  const rows = logs.map((l) => [
    formatUsageTimestamp(l.createdAt),
    l.displayName || '',
    l.email,
    USAGE_MODULE_LABELS[l.moduleId] ?? l.moduleId,
    USAGE_ACTION_LABELS[l.action] ?? l.action,
    l.detail || '',
    l.userAgent || '',
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `使用者使用紀錄_${today}.csv`;
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1000);
}
