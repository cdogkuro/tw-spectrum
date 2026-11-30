import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '發生未預期的存取或系統錯誤',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyMessage = '系統驗證或資料存取時發生錯誤，請重新整理頁面後再試。';
    if (this.state.errorMessage.includes('Quota exceeded')) {
      friendlyMessage = '資料庫今日免費額度已達上限，請於隔日重試或聯繫管理員。';
    } else if (
      this.state.errorMessage.includes('Missing or insufficient permissions') ||
      this.state.errorMessage.includes('permission-denied')
    ) {
      friendlyMessage = '目前帳號沒有此項操作的存取權限，請確認您的授權狀態或重新登入。';
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-semibold text-slate-950 dark:text-white">
                存取或系統發生錯誤
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {friendlyMessage}
              </p>
            </div>
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <RotateCcw className="h-4 w-4" />
              重新載入
            </button>
          </div>
        </div>
      </div>
    );
  }
}
