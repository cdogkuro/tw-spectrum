import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Compass,
  FileEdit,
  FolderKanban,
  LogOut,
  Moon,
  Shield,
  Sun,
  Wind,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import type { ContentAdminTab } from './ContentAdminModal';
import { PWAInstallButton } from './PWAInstallButton';
import type { VersionInfoContent } from '../config/version';
import { PLATFORM_MODULES, type ModuleId } from '../modules/registry';
import type { SavedSpectrumRecord } from '../modules/seismic/types/spectrum';
import type { SavedWindRecord } from '../modules/wind/types/wind';
import type { SavedFrameRecord } from '../modules/frame/types/frame';

export interface PortalHomeProps {
  isDark: boolean;
  onToggleDark: () => void;
  onSelectModule: (moduleId: ModuleId, recordId?: string) => void;
  savedSeismicRecords: SavedSpectrumRecord[];
  savedWindRecords: SavedWindRecord[];
  savedFrameRecords: SavedFrameRecord[];
  versionInfo: VersionInfoContent;
  onOpenVersionModal: () => void;
  onOpenAllowlistModal: () => void;
  onOpenContentAdmin: (initialTab: ContentAdminTab) => void;
  onExportManual: () => void;
  exportingManual: boolean;
}

function getTimeGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return '早安';
  if (hour >= 12 && hour < 18) return '午安';
  return '晚安';
}

function getAvatarInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '工';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export const PortalHome: React.FC<PortalHomeProps> = ({
  isDark,
  onToggleDark,
  onSelectModule,
  savedSeismicRecords,
  savedWindRecords,
  savedFrameRecords,
  versionInfo,
  onOpenVersionModal,
  onOpenAllowlistModal,
  onOpenContentAdmin,
  onExportManual,
  exportingManual,
}) => {
  const { user, allowlistEntry, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const totalSavedCount =
    savedSeismicRecords.length + savedWindRecords.length + savedFrameRecords.length;

  const recentRecords = useMemo(() => {
    const seismicItems = savedSeismicRecords.map((rec) => ({
      id: rec.id,
      moduleId: 'seismic' as ModuleId,
      moduleLabel: '01 · 耐震反應譜',
      name: rec.name,
      siteLabel: `${rec.summary.locationLabel} · ${rec.summary.soilLabel}`,
      metricLabel: `Vd ${rec.summary.Vd.toFixed(2)} tf`,
      updatedAt: rec.updatedAt,
    }));
    const windItems = savedWindRecords.map((rec) => ({
      id: rec.id,
      moduleId: 'wind' as ModuleId,
      moduleLabel: '02 · 耐風設計風力',
      name: rec.name,
      siteLabel: `${rec.summary.locationLabel} · ${rec.summary.terrainLabel}`,
      metricLabel: `V_D ${rec.summary.baseShearDTf.toFixed(2)} tf`,
      updatedAt: rec.updatedAt,
    }));
    const frameItems = savedFrameRecords.map((rec) => ({
      id: rec.id,
      moduleId: 'frame' as ModuleId,
      moduleLabel: '03 · 平面剛架結構學',
      name: rec.name,
      siteLabel: `${rec.summary.nodeCount} 節點 · ${rec.summary.memberCount} 桿件 · r=${rec.summary.indeterminacy}`,
      metricLabel: `Mmax ${rec.summary.maxMoment.toFixed(2)} ${rec.summary.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m'}`,
      updatedAt: rec.updatedAt,
    }));
    return [...seismicItems, ...windItems, ...frameItems]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 8);
  }, [savedSeismicRecords, savedWindRecords, savedFrameRecords]);

  const { greeting, todayLabel } = useMemo(() => {
    const now = new Date();
    return {
      greeting: getTimeGreeting(now),
      todayLabel: now.toLocaleDateString('zh-TW', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long',
      }),
    };
  }, []);

  const displayName =
    allowlistEntry?.displayName?.trim() ||
    user?.displayName?.trim() ||
    user?.email?.split('@')[0] ||
    '工程師';
  const roleLabel = isAdmin ? '系統管理員' : '授權使用者';
  const showPhoto = Boolean(user?.photoURL) && !avatarFailed;

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe px-safe backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          {/* Zone 1: Platform Brand Wordmark */}
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate text-sm font-bold tracking-tight text-slate-950 sm:text-base dark:text-white whitespace-nowrap">
              結構工程計算平台
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="shrink-0 font-mono text-xs font-semibold text-slate-500 underline-offset-4 transition-colors hover:text-blue-700 hover:underline dark:text-slate-400 dark:hover:text-sky-300 whitespace-nowrap"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-300">
            <button
              type="button"
              onClick={onExportManual}
              disabled={exportingManual}
              className="min-h-[40px] transition-colors hover:text-slate-950 disabled:opacity-60 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {exportingManual ? '產生說明書中…' : '使用說明'}
            </button>
            <button
              type="button"
              onClick={onOpenVersionModal}
              className="min-h-[40px] transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              版本紀錄
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('version')}
                  className="min-h-[40px] transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  說明後台
                </button>
                <button
                  type="button"
                  onClick={onOpenAllowlistModal}
                  className="inline-flex min-h-[40px] items-center gap-1.5 transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  <span>白名單管理</span>
                  {pendingRequestCount > 0 && (
                    <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                      ({pendingRequestCount})
                    </span>
                  )}
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => onSelectModule('frame')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap shrink-0"
            >
              <span>平面剛架模組</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1200px] px-4 py-8 pb-16 sm:px-6 lg:py-10">
        {/* Workspace Utility Row (Theme, PWA Install, Account, Mobile Admin Actions) */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              主頁選單
            </span>
            <span aria-hidden="true">·</span>
            <span>共用 Firebase 帳號授權</span>
            {versionInfo.author && (
              <>
                <span aria-hidden="true">·</span>
                <span>作者：{versionInfo.author}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-500" />
              )}
              <span>{isDark ? '淺色' : '深色'}</span>
            </button>

            <button
              type="button"
              onClick={onExportManual}
              disabled={exportingManual}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 md:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-4 w-4 text-blue-600 dark:text-sky-400" />
              <span>使用說明</span>
            </button>

            <PWAInstallButton />

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('version')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 md:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <FileEdit className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                  <span>說明後台</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAllowlistModal}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 md:hidden dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 whitespace-nowrap shrink-0"
                >
                  <Shield className="h-4 w-4" />
                  <span>白名單</span>
                </button>
              </>
            )}

            {user?.email && (
              <button
                type="button"
                onClick={() => void signOut()}
                title={`目前登入：${user.email}（點擊登出）`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <span className="hidden max-w-[160px] truncate font-mono text-[11px] sm:inline">
                  {user.email}
                </span>
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span>登出</span>
              </button>
            )}
          </div>
        </div>

        {/* Personalized Welcome Section */}
        <section
          aria-labelledby="portal-welcome-heading"
          className="mb-10 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              {showPhoto ? (
                <img
                  src={user!.photoURL!}
                  alt={`${displayName} 的頭像`}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-12 w-12 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 font-mono text-sm font-bold text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                >
                  {getAvatarInitials(displayName)}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>{todayLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-blue-700 dark:text-sky-400">
                    {roleLabel}
                  </span>
                  {user?.email && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate font-mono text-[11px]">{user.email}</span>
                    </>
                  )}
                </div>

                <h1
                  id="portal-welcome-heading"
                  className="mt-1.5 text-2xl font-bold tracking-tight text-slate-950 text-balance sm:text-3xl dark:text-white"
                >
                  {greeting}，{displayName}
                </h1>

                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  歡迎回到結構工程計算平台。請從下方選擇要執行的工程計算模組，或直接開啟最近儲存的本機專案接續分析。
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">已啟用模組</div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {PLATFORM_MODULES.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">本機專案</div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {totalSavedCount}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Registered Modules Grid */}
        <section aria-labelledby="modules-heading" className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="modules-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              已上線計算模組
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              共 {PLATFORM_MODULES.length} 個模組
            </span>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {PLATFORM_MODULES.map((mod) => {
              const modRecordCount =
                mod.id === 'seismic'
                  ? savedSeismicRecords.length
                  : mod.id === 'wind'
                    ? savedWindRecords.length
                    : savedFrameRecords.length;
              return (
                <article
                  key={mod.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-sky-700"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                          模組 {mod.code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{mod.codeStandard}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        {mod.folderPath}
                      </span>
                    </div>

                    <div className="mt-3 flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-400">
                        {mod.id === 'wind' ? (
                          <Wind className="h-5 w-5" />
                        ) : mod.id === 'frame' ? (
                          <Compass className="h-5 w-5" />
                        ) : (
                          <Activity className="h-5 w-5" />
                        )}
                      </div>
                      <h3 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
                        {mod.name}
                      </h3>
                    </div>

                    <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      {mod.description}
                    </p>

                    <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                      {mod.capabilities.map((cap, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-0.5 font-mono text-slate-400 dark:text-slate-500">
                            —
                          </span>
                          <span>{cap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>狀態：已啟用</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        本機已存 {modRecordCount} 筆專案
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectModule(mod.id)}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap"
                    >
                      <span>進入模組</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </article>
              );
            })}

            {/* Clean Architectural Guide Panel (Non-clickable info panel — zero dead stubs) */}
            <aside className="flex flex-col justify-between rounded-xl border border-dashed border-slate-300 bg-slate-100/50 p-6 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900/40">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                    模組擴充架構
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>獨立歸檔與共用權限</span>
                </div>

                <div className="mt-3 flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    <FolderKanban className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    後續模組擴充保留位
                  </h3>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  平台已完成模組化拆分，未來新增其他工程計算模組（例如基礎承載力、RC／鋼構斷面檢核等）時，只需建立獨立模組資料夾並於模組註冊表登錄即可上線。
                </p>

                <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 border-t border-slate-200/80 pt-4 text-xs sm:grid-cols-2 dark:border-slate-800">
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">共用認證與權限</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/auth/ · src/firebase.ts
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">模組註冊表</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/modules/registry.ts
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">第 01 模組（耐震）</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/modules/seismic/
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">第 02 模組（耐風）</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/modules/wind/
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">第 03 模組（平面剛架）</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/modules/frame/
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="mt-4 border-t border-slate-200/80 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                新模組將自動繼承現有 Firebase 帳號登入、白名單審核、深淺色模式與 PWA 離線安裝能力。
              </div>
            </aside>
          </div>
        </section>

        {/* Recent Saved Projects Quick Access */}
        <section aria-labelledby="recent-projects-heading" className="mt-12 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="recent-projects-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                最近儲存之本機專案
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                點擊任一紀錄可直接進入對應模組並載入該專案參數
              </p>
            </div>
            {totalSavedCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                顯示最近 {recentRecords.length} / {totalSavedCount} 筆
              </span>
            )}
          </div>

          {recentRecords.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-6 py-5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  目前尚未儲存任何專案紀錄
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  進入任一工程計算模組並點擊右上角「儲存專案」後，紀錄將顯示於此處供快速開啟。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectModule('seismic')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/50 dark:hover:text-sky-300 whitespace-nowrap"
                >
                  <span>開啟耐震模組</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectModule('wind')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/50 dark:hover:text-sky-300 whitespace-nowrap"
                >
                  <span>開啟耐風模組</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectModule('frame')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/50 dark:hover:text-sky-300 whitespace-nowrap"
                >
                  <span>開啟平面剛架模組</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">專案名稱</th>
                    <th className="px-4 py-3 font-medium">所屬模組</th>
                    <th className="hidden px-4 py-3 font-medium sm:table-cell">工址 / 條件</th>
                    <th className="px-4 py-3 text-right font-medium">關鍵指標</th>
                    <th className="hidden px-4 py-3 text-right font-medium md:table-cell">
                      更新日期
                    </th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {recentRecords.map((rec) => (
                    <tr
                      key={`${rec.moduleId}-${rec.id}`}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                        {rec.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {rec.moduleLabel}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-500 sm:table-cell dark:text-slate-400">
                        {rec.siteLabel}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {rec.metricLabel}
                      </td>
                      <td className="hidden px-4 py-3 text-right font-mono tabular-nums text-slate-500 md:table-cell dark:text-slate-400">
                        {formatDate(rec.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectModule(rec.moduleId, rec.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50 dark:text-sky-400 dark:hover:bg-sky-950/60 whitespace-nowrap"
                        >
                          <span>開啟</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
