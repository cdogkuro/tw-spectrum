import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lock,
  LogOut,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { DISPLAY_NAME_MAX_LENGTH, NOTE_MAX_LENGTH } from '../firebase';

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    authLoading,
    accessLoading,
    isAuthorized,
    myAccessRequest,
    authError,
    signInWithGoogle,
    signOut,
    submitAccessRequest,
    withdrawAccessRequest,
  } = useAuth();

  const [signingIn, setSigningIn] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<string | null>(null);

  // Sync saved theme preference even before main App mounts
  useEffect(() => {
    try {
      const saved = localStorage.getItem('tw_spectrum_theme');
      if (saved === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (myAccessRequest) {
      setDisplayName(myAccessRequest.displayName || user?.displayName || '');
      setNote(myAccessRequest.note || '');
    } else if (user) {
      setDisplayName(user.displayName || '');
      setNote('');
    }
  }, [myAccessRequest, user]);

  if (authLoading || accessLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-slate-700 dark:bg-[#0B0F17] dark:text-slate-300">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600 dark:border-slate-700 dark:border-t-sky-400" />
          <p className="text-sm font-medium">正在驗證帳號授權狀態…</p>
        </div>
      </div>
    );
  }

  // Signed in & verified on allowlist (or admin) -> unlock full application
  if (user && user.emailVerified && isAuthorized) {
    return <>{children}</>;
  }

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setRequestFeedback(null);
    try {
      await submitAccessRequest(displayName, note);
      setRequestFeedback(
        myAccessRequest?.status === 'pending'
          ? '已更新您的授權申請備註，請等待管理員審核。'
          : '已送出授權申請，管理員核准後畫面將自動解鎖。'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    setSubmitting(true);
    setRequestFeedback(null);
    try {
      await withdrawAccessRequest();
      setNote('');
      setRequestFeedback('已撤回先前送出的申請。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 pt-[calc(2.5rem+env(safe-area-inset-top,0px))] pr-[calc(1rem+env(safe-area-inset-right,0px))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] pl-[calc(1rem+env(safe-area-inset-left,0px))] text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {/* Brand Header */}
        <div className="mb-6 flex items-center gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white dark:bg-sky-600">
            {user ? <Lock className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
              台灣耐震反應譜計算系統
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              授權使用者專屬存取 · 建築物耐震設計規範
            </p>
          </div>
        </div>

        {/* Case 1: Not Signed In */}
        {!user && (
          <div className="space-y-5">
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              本系統已啟用授權白名單存取控管。請使用已獲管理員授權之 Google 帳號登入以進入計算作業區。
            </p>

            {authError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:hover:bg-slate-800"
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>{signingIn ? '正在開啟 Google 登入…' : '使用 Google 帳號登入'}</span>
            </button>

            <p className="text-center text-[11px] text-slate-400 dark:text-slate-500">
              尚未在白名單內的使用者登入後，可直接向管理員送出授權申請。
            </p>
          </div>
        )}

        {/* Case 2: Signed In but Email Not Verified */}
        {user && !user.emailVerified && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
              此 Google 帳號的電子郵件尚未完成驗證，無法進行白名單比對。請改用已完成驗證之帳號登入。
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" />
              切換其他帳號
            </button>
          </div>
        )}

        {/* Case 3: Signed In & Verified, but NOT on Allowlist (or disabled) */}
        {user && user.emailVerified && !isAuthorized && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {user.displayName || '已登入使用者'}
                </p>
                <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                  {user.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                切換帳號
              </button>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              您的帳號目前尚未列入授權白名單（或權限已暫停）。請聯繫系統管理員將您的 Email 加入白名單，或於下方送出使用申請。
            </div>

            {/* Access Request Status / Form */}
            {myAccessRequest?.status === 'rejected' ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold">存取申請未獲核准</p>
                  <p className="leading-relaxed">
                    管理員已駁回此帳號的使用申請。如有疑問請直接聯繫系統管理員。
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitRequest} className="space-y-3">
                {myAccessRequest?.status === 'pending' && (
                  <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-800 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-200">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      您已送出存取申請，目前審核中。管理員核准後此頁面將自動進入系統。
                    </span>
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    姓名 / 稱謂
                  </span>
                  <input
                    type="text"
                    maxLength={DISPLAY_NAME_MAX_LENGTH}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="例如：王小明（結構技師）"
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    申請說明 / 所屬單位（選填）
                  </span>
                  <textarea
                    rows={2}
                    maxLength={NOTE_MAX_LENGTH}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="簡述所屬單位或用途，方便管理員辨識核准"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                {requestFeedback && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{requestFeedback}</span>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
                  >
                    <Send className="h-4 w-4" />
                    {submitting
                      ? '處理中…'
                      : myAccessRequest?.status === 'pending'
                        ? '更新申請說明'
                        : '送出授權申請'}
                  </button>

                  {myAccessRequest?.status === 'pending' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleWithdraw()}
                      className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      撤回
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
