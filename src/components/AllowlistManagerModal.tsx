import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Download,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  type AccessRequestDoc,
  type AllowedUserDoc,
  useAuth,
} from '../auth/AuthContext';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DISPLAY_NAME_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  OperationType,
  db,
  handleFirestoreError,
  hashEmail,
  isValidEmailInput,
  normalizeEmail,
} from '../firebase';
import {
  USAGE_ACTION_LABELS,
  USAGE_MODULE_LABELS,
  type UsageAction,
  type UsageLogDoc,
  type UsageModuleId,
  exportUsageLogsCsv,
  formatUsageTimestamp,
} from '../utils/usageLogger';

interface AllowlistManagerModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (message: string) => void;
}

type ModalTab = 'allowlist' | 'requests' | 'usage_logs';

const ACTION_BADGE_CLASSES: Record<UsageAction, string> = {
  login: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  open_module: 'bg-blue-100 text-blue-800 dark:bg-sky-950/70 dark:text-sky-300',
  export_word: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
  export_pdf: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  export_csv: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300',
  export_manual: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300',
  save_record: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
};

export const AllowlistManagerModal: React.FC<AllowlistManagerModalProps> = ({
  open,
  onClose,
  onToast,
}) => {
  const { user, isAdmin, isBootstrapAdmin } = useAuth();
  const [tab, setTab] = useState<ModalTab>('allowlist');
  const [allowedUsers, setAllowedUsers] = useState<AllowedUserDoc[]>([]);
  const [requests, setRequests] = useState<AccessRequestDoc[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogDoc[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logModuleFilter, setLogModuleFilter] = useState<'all' | UsageModuleId>('all');
  const [logActionFilter, setLogActionFilter] = useState<'all' | UsageAction>('all');
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'user' | 'admin'>('user');
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    if (!open || !isAdmin) return;

    const unsubUsers = onSnapshot(
      collection(db, 'allowed_users'),
      (snap) => {
        const list: AllowedUserDoc[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            email: String(d.email ?? ''),
            displayName: String(d.displayName ?? ''),
            role: d.role === 'admin' ? 'admin' : 'user',
            enabled: Boolean(d.enabled),
            addedByUid: String(d.addedByUid ?? ''),
            addedByEmail: String(d.addedByEmail ?? ''),
            createdAt: d.createdAt ?? null,
            updatedAt: d.updatedAt ?? null,
          });
        });
        list.sort((a, b) => a.email.localeCompare(b.email));
        setAllowedUsers(list);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'allowed_users');
        } catch (e) {
          setFatalError(e instanceof Error ? e : new Error(String(e)));
        }
      }
    );

    const unsubReqs = onSnapshot(
      collection(db, 'access_requests'),
      (snap) => {
        const list: AccessRequestDoc[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            uid: String(d.uid ?? ''),
            email: String(d.email ?? ''),
            displayName: String(d.displayName ?? ''),
            note: String(d.note ?? ''),
            status:
              d.status === 'approved' || d.status === 'rejected' ? d.status : 'pending',
            createdAt: d.createdAt ?? null,
            updatedAt: d.updatedAt ?? null,
          });
        });
        const order = { pending: 0, approved: 1, rejected: 2 };
        list.sort((a, b) => order[a.status] - order[b.status] || a.email.localeCompare(b.email));
        setRequests(list);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'access_requests');
        } catch (e) {
          setFatalError(e instanceof Error ? e : new Error(String(e)));
        }
      }
    );

    return () => {
      unsubUsers();
      unsubReqs();
    };
  }, [open, isAdmin]);

  // Subscribe to recent 200 usage logs when Usage Logs tab is active
  useEffect(() => {
    if (!open || !isAdmin || tab !== 'usage_logs') return;
    setUsageLoading(true);
    setUsageError(null);
    const q = query(collection(db, 'usage_logs'), orderBy('createdAt', 'desc'), limit(200));
    const unsubLogs = onSnapshot(
      q,
      (snap) => {
        const list: UsageLogDoc[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const act = String(d.action ?? 'login') as UsageAction;
          const mod = String(d.moduleId ?? 'portal') as UsageModuleId;
          list.push({
            id: docSnap.id,
            uid: String(d.uid ?? ''),
            email: String(d.email ?? ''),
            displayName: String(d.displayName ?? ''),
            action: act in USAGE_ACTION_LABELS ? act : 'login',
            moduleId: mod in USAGE_MODULE_LABELS ? mod : 'portal',
            detail: String(d.detail ?? ''),
            userAgent: String(d.userAgent ?? ''),
            createdAt: d.createdAt ?? null,
          });
        });
        setUsageLogs(list);
        setUsageLoading(false);
      },
      (error) => {
        setUsageLoading(false);
        setUsageError(
          error instanceof Error && error.message.includes('permission')
            ? 'Firestore 尚未部署最新的 usage_logs 安全規則（請於 Firebase 部署 firestore.rules 後重新開啟）。'
            : `讀取使用紀錄失敗：${error instanceof Error ? error.message : String(error)}`
        );
      }
    );

    return () => {
      unsubLogs();
    };
  }, [open, isAdmin, tab]);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests]
  );

  const filteredUsageLogs = useMemo(() => {
    const kw = logSearch.trim().toLowerCase();
    return usageLogs.filter((l) => {
      if (logModuleFilter !== 'all' && l.moduleId !== logModuleFilter) return false;
      if (logActionFilter !== 'all' && l.action !== logActionFilter) return false;
      if (!kw) return true;
      return (
        l.email.toLowerCase().includes(kw) ||
        l.displayName.toLowerCase().includes(kw) ||
        l.detail.toLowerCase().includes(kw) ||
        l.userAgent.toLowerCase().includes(kw)
      );
    });
  }, [usageLogs, logSearch, logModuleFilter, logActionFilter]);

  const usageStats = useMemo(() => {
    const uniqueUsers = new Set(usageLogs.map((l) => l.email)).size;
    const todayStr = new Date().toISOString().slice(0, 10);
    let todayCount = 0;
    const modCount: Record<string, number> = {};
    for (const l of usageLogs) {
      if (l.createdAt && typeof l.createdAt.toDate === 'function') {
        const d = l.createdAt.toDate();
        const pad = (n: number) => String(n).padStart(2, '0');
        const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        if (ds === todayStr) todayCount += 1;
      }
      if (l.moduleId !== 'portal') {
        modCount[l.moduleId] = (modCount[l.moduleId] ?? 0) + 1;
      }
    }
    let topModule = '—';
    let topCount = 0;
    for (const [m, c] of Object.entries(modCount)) {
      if (c > topCount) {
        topCount = c;
        topModule = USAGE_MODULE_LABELS[m as UsageModuleId] ?? m;
      }
    }
    return {
      total: usageLogs.length,
      uniqueUsers,
      todayCount,
      topModule,
    };
  }, [usageLogs]);

  if (!open || !isAdmin || !user || !user.email) return null;

  const adminEmail = normalizeEmail(user.email);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalized = normalizeEmail(newEmail);
    if (!isValidEmailInput(normalized)) {
      setFormError('請輸入有效的 Google Email 地址。');
      return;
    }

    if (normalized === BOOTSTRAP_ADMIN_EMAIL) {
      setFormError('系統主要管理員帳號已預設具備永久管理權限，無需重複新增。');
      return;
    }

    const cleanName = newName.trim().slice(0, DISPLAY_NAME_MAX_LENGTH);
    const assignedRole: 'user' | 'admin' = isBootstrapAdmin ? newRole : 'user';

    setBusyId('add-form');
    try {
      const emailHash = await hashEmail(normalized);
      const existingEntry = allowedUsers.find((u) => u.id === emailHash);
      const path = `allowed_users/${emailHash}`;
      const docRef = doc(db, 'allowed_users', emailHash);

      if (existingEntry) {
        if (existingEntry.role === 'admin' && !isBootstrapAdmin) {
          setFormError('僅系統主要管理員可修改管理員層級帳號。');
          return;
        }
        await updateDoc(docRef, {
          displayName: cleanName || existingEntry.displayName,
          role: isBootstrapAdmin ? assignedRole : existingEntry.role,
          enabled: true,
          updatedAt: serverTimestamp(),
        });
        onToast(`已更新並啟用「${normalized}」`);
      } else {
        await setDoc(docRef, {
          email: normalized,
          displayName: cleanName,
          role: assignedRole,
          enabled: true,
          addedByUid: user.uid,
          addedByEmail: adminEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onToast(`已將「${normalized}」加入白名單`);
      }

      setNewEmail('');
      setNewName('');
      setNewRole('user');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'allowed_users');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleEnabled = async (entry: AllowedUserDoc) => {
    if (entry.role === 'admin' && !isBootstrapAdmin) return;
    setBusyId(entry.id);
    const path = `allowed_users/${entry.id}`;
    try {
      await updateDoc(doc(db, 'allowed_users', entry.id), {
        enabled: !entry.enabled,
        updatedAt: serverTimestamp(),
      });
      onToast(entry.enabled ? `已暫停「${entry.email}」存取權限` : `已重新啟用「${entry.email}」`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleRole = async (entry: AllowedUserDoc) => {
    if (!isBootstrapAdmin) return;
    setBusyId(entry.id);
    const path = `allowed_users/${entry.id}`;
    const nextRole = entry.role === 'admin' ? 'user' : 'admin';
    try {
      await updateDoc(doc(db, 'allowed_users', entry.id), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      onToast(
        nextRole === 'admin'
          ? `已將「${entry.email}」設為管理員`
          : `已將「${entry.email}」調整為一般使用者`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAllowed = async (entry: AllowedUserDoc) => {
    if (entry.role === 'admin' && !isBootstrapAdmin) return;
    setBusyId(entry.id);
    const path = `allowed_users/${entry.id}`;
    try {
      await deleteDoc(doc(db, 'allowed_users', entry.id));
      onToast(`已從白名單移除「${entry.email}」`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveRequest = async (req: AccessRequestDoc) => {
    setBusyId(req.id);
    const normalized = normalizeEmail(req.email);
    try {
      const emailHash = await hashEmail(normalized);
      const existingEntry = allowedUsers.find((u) => u.id === emailHash);
      const batch = writeBatch(db);
      const allowRef = doc(db, 'allowed_users', emailHash);
      const reqRef = doc(db, 'access_requests', req.id);

      if (existingEntry) {
        batch.update(allowRef, {
          enabled: true,
          displayName: (req.displayName || existingEntry.displayName).slice(
            0,
            DISPLAY_NAME_MAX_LENGTH
          ),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(allowRef, {
          email: normalized,
          displayName: req.displayName.slice(0, DISPLAY_NAME_MAX_LENGTH),
          role: 'user',
          enabled: true,
          addedByUid: user.uid,
          addedByEmail: adminEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.update(reqRef, {
        status: 'approved',
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      onToast(`已核准「${normalized}」並加入白名單`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `access_requests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (req: AccessRequestDoc) => {
    setBusyId(req.id);
    const path = `access_requests/${req.id}`;
    try {
      await updateDoc(doc(db, 'access_requests', req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      onToast(`已駁回「${req.email}」之存取申請`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRequest = async (req: AccessRequestDoc) => {
    setBusyId(req.id);
    const path = `access_requests/${req.id}`;
    try {
      await deleteDoc(doc(db, 'access_requests', req.id));
      onToast('已刪除該筆申請紀錄');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUsageLog = async (logItem: UsageLogDoc) => {
    setBusyId(logItem.id);
    try {
      await deleteDoc(doc(db, 'usage_logs', logItem.id));
      onToast('已刪除該筆使用紀錄');
    } catch (error) {
      onToast(
        `刪除失敗：${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleClearFilteredLogs = async () => {
    if (filteredUsageLogs.length === 0) return;
    setBusyId('clear-logs');
    try {
      const targetIds = filteredUsageLogs.map((l) => l.id);
      for (let i = 0; i < targetIds.length; i += 400) {
        const batch = writeBatch(db);
        for (const id of targetIds.slice(i, i + 400)) {
          batch.delete(doc(db, 'usage_logs', id));
        }
        await batch.commit();
      }
      setConfirmClearLogs(false);
      onToast(`已清空 ${targetIds.length} 筆使用紀錄`);
    } catch (error) {
      onToast(
        `清空紀錄失敗：${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div
        className={`flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all dark:border-slate-800 dark:bg-slate-900 ${
          tab === 'usage_logs' ? 'max-w-4xl' : 'max-w-2xl'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-blue-600 dark:text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                使用者管理與使用紀錄
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                管理授權白名單、審核存取申請，並查閱平台操作與報表匯出紀錄
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉使用者管理"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTab('allowlist')}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
              tab === 'allowlist'
                ? 'bg-blue-600 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            白名單帳號（{allowedUsers.length + 1}）
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
              tab === 'requests'
                ? 'bg-blue-600 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            存取申請審核
            {pendingCount > 0 && (
              <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('usage_logs');
              setConfirmClearLogs(false);
            }}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
              tab === 'usage_logs'
                ? 'bg-blue-600 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            使用紀錄
            {usageLogs.length > 0 && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  tab === 'usage_logs'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                }`}
              >
                {usageLogs.length}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'allowlist' ? (
            <div className="space-y-5">
              {/* Add Authorized Email Form */}
              <form
                onSubmit={handleAddUser}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <UserPlus className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                  新增授權 Google 帳號
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.4fr_1fr]">
                  <input
                    type="email"
                    required
                    maxLength={EMAIL_MAX_LENGTH}
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="使用者 Google Email（例如 name@gmail.com）"
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    maxLength={DISPLAY_NAME_MAX_LENGTH}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="姓名或單位備註（選填）"
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {isBootstrapAdmin ? (
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      <span>權限角色</span>
                      <select
                        value={newRole}
                        onChange={(e) =>
                          setNewRole(e.target.value === 'admin' ? 'admin' : 'user')
                        }
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="user">一般授權使用者</option>
                        <option value="admin">協同管理員（可管理一般名單）</option>
                      </select>
                    </label>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      新增帳號預設為「一般授權使用者」
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={busyId === 'add-form'}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    加入白名單
                  </button>
                </div>

                {formError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {formError}
                  </p>
                )}
              </form>

              {/* Allowlist Entries */}
              <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {/* Pinned Bootstrap Admin Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50/50 px-4 py-3 dark:bg-sky-950/25">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {BOOTSTRAP_ADMIN_EMAIL}
                      </span>
                      <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-sky-600">
                        系統主要管理員
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      永久保留最高管理權限，無法被停用或刪除
                    </p>
                  </div>
                </div>

                {allowedUsers.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    目前尚未新增其他授權帳號，請於上方輸入 Email 加入白名單。
                  </div>
                ) : (
                  allowedUsers.map((entry) => {
                    const canManage = isBootstrapAdmin || entry.role === 'user';
                    const isBusy = busyId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`truncate font-mono text-xs font-semibold ${
                                entry.enabled
                                  ? 'text-slate-900 dark:text-slate-100'
                                  : 'text-slate-400 line-through dark:text-slate-500'
                              }`}
                            >
                              {entry.email}
                            </span>
                            {entry.role === 'admin' && (
                              <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                                管理員
                              </span>
                            )}
                            {!entry.enabled && (
                              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                                已停用
                              </span>
                            )}
                          </div>
                          {entry.displayName && (
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {entry.displayName}
                            </p>
                          )}
                        </div>

                        {canManage && (
                          <div className="flex shrink-0 items-center gap-1.5">
                            {isBootstrapAdmin && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleRole(entry)}
                                className="min-h-[34px] rounded-lg border border-slate-200 px-2.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                {entry.role === 'admin' ? '降為一般' : '設為管理員'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleEnabled(entry)}
                              className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-50 ${
                                entry.enabled
                                  ? 'border-amber-200 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/50'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/50'
                              }`}
                            >
                              {entry.enabled ? '暫停' : '啟用'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteAllowed(entry)}
                              aria-label={`移除 ${entry.email}`}
                              className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : tab === 'requests' ? (
            <div className="space-y-3">
              {requests.length === 0 ? (
                <div className="rounded-xl border border-slate-200 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  目前沒有任何使用者存取申請紀錄。
                </div>
              ) : (
                requests.map((req) => {
                  const isBusy = busyId === req.id;
                  return (
                    <div
                      key={req.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-white">
                              {req.email}
                            </span>
                            {req.status === 'pending' && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                待審核
                              </span>
                            )}
                            {req.status === 'approved' && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                已核准
                              </span>
                            )}
                            {req.status === 'rejected' && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                                已駁回
                              </span>
                            )}
                          </div>
                          {req.displayName && (
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              申請人：{req.displayName}
                            </p>
                          )}
                          {req.note && (
                            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                              備註：{req.note}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {req.status !== 'approved' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApproveRequest(req)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              核准加入
                            </button>
                          )}
                          {req.status === 'pending' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRejectRequest(req)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-200 px-3 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              駁回
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteRequest(req)}
                            aria-label="刪除申請紀錄"
                            className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">近期紀錄筆數</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-950 dark:text-white">
                    {usageStats.total}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">活躍帳號數</div>
                  <div className="mt-1 font-mono text-lg font-bold text-blue-700 dark:text-sky-400">
                    {usageStats.uniqueUsers}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">今日操作次數</div>
                  <div className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {usageStats.todayCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">最常使用模組</div>
                  <div className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {usageStats.topModule}
                  </div>
                </div>
              </div>

              {/* Filter & Action Toolbar */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="搜尋 Email、姓名或操作說明…"
                    className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <select
                  value={logModuleFilter}
                  onChange={(e) => setLogModuleFilter(e.target.value as 'all' | UsageModuleId)}
                  aria-label="依模組篩選"
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="all">全部模組</option>
                  {(Object.keys(USAGE_MODULE_LABELS) as UsageModuleId[]).map((modId) => (
                    <option key={modId} value={modId}>
                      {USAGE_MODULE_LABELS[modId]}
                    </option>
                  ))}
                </select>
                <select
                  value={logActionFilter}
                  onChange={(e) => setLogActionFilter(e.target.value as 'all' | UsageAction)}
                  aria-label="依動作篩選"
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="all">全部動作</option>
                  {(Object.keys(USAGE_ACTION_LABELS) as UsageAction[]).map((act) => (
                    <option key={act} value={act}>
                      {USAGE_ACTION_LABELS[act]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={filteredUsageLogs.length === 0}
                  onClick={() => {
                    exportUsageLogsCsv(filteredUsageLogs);
                    onToast(`已匯出 ${filteredUsageLogs.length} 筆使用紀錄 CSV`);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  匯出 CSV
                </button>
                {filteredUsageLogs.length > 0 && !confirmClearLogs && (
                  <button
                    type="button"
                    disabled={busyId === 'clear-logs'}
                    onClick={() => setConfirmClearLogs(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空篩選紀錄
                  </button>
                )}
                {confirmClearLogs && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === 'clear-logs'}
                      onClick={() => void handleClearFilteredLogs()}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      確認刪除 ({filteredUsageLogs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearLogs(false)}
                      className="min-h-[36px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>

              {/* Error banner (e.g., rules not yet deployed) */}
              {usageError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{usageError}</p>
                </div>
              )}

              {/* Activity Table */}
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                {usageLoading ? (
                  <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    正在讀取最新使用紀錄…
                  </div>
                ) : filteredUsageLogs.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    {usageLogs.length === 0
                      ? '目前尚無使用者操作紀錄（使用者登入、開啟模組、儲存專案或匯出報告時將自動記錄）。'
                      : '沒有符合目前篩選條件的紀錄。'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                          <th className="px-3 py-2.5 font-semibold whitespace-nowrap">時間</th>
                          <th className="px-3 py-2.5 font-semibold whitespace-nowrap">使用者</th>
                          <th className="px-3 py-2.5 font-semibold whitespace-nowrap">模組</th>
                          <th className="px-3 py-2.5 font-semibold whitespace-nowrap">動作</th>
                          <th className="px-3 py-2.5 font-semibold">詳細說明</th>
                          <th className="px-3 py-2.5 font-semibold whitespace-nowrap">裝置</th>
                          <th className="px-2 py-2.5 text-right font-semibold">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredUsageLogs.map((logItem) => (
                          <tr
                            key={logItem.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap dark:text-slate-400">
                              {formatUsageTimestamp(logItem.createdAt)}
                            </td>
                            <td className="px-3 py-2">
                              <div className="max-w-[180px] truncate font-medium text-slate-900 dark:text-white">
                                {logItem.displayName || logItem.email.split('@')[0]}
                              </div>
                              <div className="max-w-[180px] truncate font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                                {logItem.email}
                              </div>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {USAGE_MODULE_LABELS[logItem.moduleId] ?? logItem.moduleId}
                              </span>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${ACTION_BADGE_CLASSES[logItem.action]}`}
                              >
                                {USAGE_ACTION_LABELS[logItem.action] ?? logItem.action}
                              </span>
                            </td>
                            <td className="max-w-[220px] truncate px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300" title={logItem.detail}>
                              {logItem.detail || '—'}
                            </td>
                            <td className="px-3 py-2 font-mono text-[10.5px] text-slate-500 whitespace-nowrap dark:text-slate-400">
                              {logItem.userAgent || '—'}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button
                                type="button"
                                disabled={busyId === logItem.id}
                                onClick={() => void handleDeleteUsageLog(logItem)}
                                aria-label="刪除此筆紀錄"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                顯示最近 200 筆雲端操作紀錄（即時同步，篩選結果共 {filteredUsageLogs.length} 筆）。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
