import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 rounded-[4px] border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-800 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap shrink-0 cursor-pointer'
            : 'inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#38bdf8] dark:hover:border-[#3b82f6] dark:hover:bg-[#1b2433] whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        <Download className={compact ? 'h-3 w-3 shrink-0' : 'h-4 w-4 shrink-0'} />
        <span>安裝至平板</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-[#212c3d] dark:bg-[#0f141c]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isIOS ? '安裝至 iPad / iPhone 主畫面' : '安裝至 Android 平板桌面'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="關閉安裝說明"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>1. 使用 Safari 開啟本應用程式網址。</li>
                <li>2. 點選上方工具列的「分享」圖示。</li>
                <li>3. 選擇「加入主畫面」，即可離線全螢幕開啟使用。</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>1. 請務必使用 Android 平板的 <strong>Chrome</strong> 或 <strong>Edge</strong> 瀏覽器直接開啟本網址（不可使用 LINE 或內嵌視窗開啟）。</li>
                <li>2. 點選右上角「⋮」選單 → 選擇<strong>「加到主畫面」→「安裝」</strong>（或點選網址列右側的「安裝應用程式」圖示）。</li>
                <li>3. 若在開發預覽網址（需登入 Google 帳號）僅看到「建立捷徑」，請先於 Google AI Studio 右上角按 <strong>Deploy</strong> 部署為公開網址，再用平板 Chrome 開啟即可獨立安裝並離線使用。</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              我知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-md md:bottom-4 dark:border-amber-700/60 dark:bg-amber-950/90 dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>離線模式運作中 · 所有計算與本機儲存均可正常使用</span>
    </div>
  );
};
