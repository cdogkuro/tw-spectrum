import { useCallback, useEffect, useState } from 'react';
import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../auth/AuthContext';
import {
  DEFAULT_MODULE_DESCRIPTIONS,
  cloneModuleDescriptions,
  isModuleDescriptionDifferentFromDefault,
  type ModuleDescriptionEntry,
  type ModuleDescriptionsMap,
} from '../config/moduleDescriptions';
import {
  DEFAULT_PUBLISHED_MODULES,
  type PublishedModulesMap,
} from '../config/moduleVisibility';
import {
  DEFAULT_USER_MANUAL_CONTENT,
  type ManualChapter,
  type UserManualContent,
} from '../config/userManualDefaults';
import {
  DEFAULT_VERSION_INFO_CONTENT,
  type VersionHistoryEntry,
  type VersionInfoContent,
} from '../config/version';
import { PLATFORM_MODULES, type ModuleId } from '../modules/registry';
import {
  AUTHOR_MAX_LENGTH,
  CHANGELOG_CHANGES_MAX_ITEMS,
  CHANGELOG_CHANGE_MAX_LENGTH,
  CHANGELOG_MAX_ENTRIES,
  CHANGELOG_SUMMARY_MAX_LENGTH,
  DATE_REGEX,
  MANUAL_AUDIENCE_MAX_LENGTH,
  MANUAL_CHAPTERS_MAX_COUNT,
  MANUAL_CHAPTER_BODY_MAX_LENGTH,
  MANUAL_CHAPTER_TITLE_MAX_LENGTH,
  MANUAL_CODE_MAX_LENGTH,
  MANUAL_PLATFORMS_MAX_LENGTH,
  MANUAL_QUICK_BODY_MAX_LENGTH,
  MANUAL_QUICK_TITLE_MAX_LENGTH,
  MANUAL_SUBTITLE_MAX_LENGTH,
  MANUAL_SYSTEM_NAME_MAX_LENGTH,
  MANUAL_TITLE_MAX_LENGTH,
  MODULE_CAPABILITIES_MAX_ITEMS,
  MODULE_CAPABILITY_MAX_LENGTH,
  MODULE_DESC_MAX_LENGTH,
  MODULE_NAME_MAX_LENGTH,
  MODULE_STANDARD_MAX_LENGTH,
  OperationType,
  SEMVER_DESC_MAX_LENGTH,
  SEMVER_TITLE_MAX_LENGTH,
  VERSION_MAX_LENGTH,
  VERSION_REGEX,
  db,
  handleFirestoreError,
} from '../firebase';

const VERSION_CACHE_KEY = 'tw_spectrum_version_info_cache_v1';
const MANUAL_CACHE_KEY = 'tw_spectrum_user_manual_cache_v2';
const MODULE_VISIBILITY_CACHE_KEY = 'tw_spectrum_module_visibility_cache_v1';
const MODULE_DESCRIPTIONS_CACHE_KEY = 'tw_spectrum_module_descriptions_cache_v1';

function loadCached<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<T>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

function saveCached<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function parseVersionDoc(data: Record<string, unknown>): VersionInfoContent {
  const rawList = Array.isArray(data.changelog) ? data.changelog : [];
  const changelog: VersionHistoryEntry[] = rawList
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      version: String(item.version ?? DEFAULT_VERSION_INFO_CONTENT.currentVersion),
      date: String(item.date ?? DEFAULT_VERSION_INFO_CONTENT.releaseDate),
      summary: String(item.summary ?? ''),
      changes: Array.isArray(item.changes) ? item.changes.map((c) => String(c)) : [],
    }));

  return {
    currentVersion:
      typeof data.currentVersion === 'string' && data.currentVersion.trim()
        ? data.currentVersion.trim()
        : DEFAULT_VERSION_INFO_CONTENT.currentVersion,
    releaseDate:
      typeof data.releaseDate === 'string' && data.releaseDate.trim()
        ? data.releaseDate.trim()
        : DEFAULT_VERSION_INFO_CONTENT.releaseDate,
    author:
      typeof data.author === 'string'
        ? data.author.trim()
        : DEFAULT_VERSION_INFO_CONTENT.author,
    semverTitle:
      typeof data.semverTitle === 'string' && data.semverTitle.trim()
        ? data.semverTitle.trim()
        : DEFAULT_VERSION_INFO_CONTENT.semverTitle,
    semverDescription:
      typeof data.semverDescription === 'string'
        ? data.semverDescription
        : DEFAULT_VERSION_INFO_CONTENT.semverDescription,
    changelog: changelog.length > 0 ? changelog : DEFAULT_VERSION_INFO_CONTENT.changelog,
  };
}

function parseManualDoc(data: Record<string, unknown>): UserManualContent {
  const rawChapters = Array.isArray(data.chapters) ? data.chapters : [];
  const chapters: ManualChapter[] = rawChapters
    .filter((ch): ch is Record<string, unknown> => typeof ch === 'object' && ch !== null)
    .map((ch, idx) => ({
      id: typeof ch.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(ch.id) ? ch.id : `ch_${idx + 1}`,
      title: String(ch.title ?? `章節 ${idx + 1}`),
      body: String(ch.body ?? ''),
    }));

  return {
    docTitle:
      typeof data.docTitle === 'string' && data.docTitle.trim()
        ? data.docTitle.trim()
        : DEFAULT_USER_MANUAL_CONTENT.docTitle,
    docSubtitle:
      typeof data.docSubtitle === 'string' && data.docSubtitle.trim()
        ? data.docSubtitle.trim()
        : DEFAULT_USER_MANUAL_CONTENT.docSubtitle,
    systemName:
      typeof data.systemName === 'string' && data.systemName.trim()
        ? data.systemName.trim()
        : DEFAULT_USER_MANUAL_CONTENT.systemName,
    applicableCode:
      typeof data.applicableCode === 'string' && data.applicableCode.trim()
        ? data.applicableCode.trim()
        : DEFAULT_USER_MANUAL_CONTENT.applicableCode,
    targetAudience:
      typeof data.targetAudience === 'string' && data.targetAudience.trim()
        ? data.targetAudience.trim()
        : DEFAULT_USER_MANUAL_CONTENT.targetAudience,
    supportedPlatforms:
      typeof data.supportedPlatforms === 'string' && data.supportedPlatforms.trim()
        ? data.supportedPlatforms.trim()
        : DEFAULT_USER_MANUAL_CONTENT.supportedPlatforms,
    quickGuideTitle:
      typeof data.quickGuideTitle === 'string'
        ? data.quickGuideTitle
        : DEFAULT_USER_MANUAL_CONTENT.quickGuideTitle,
    quickGuideBody:
      typeof data.quickGuideBody === 'string'
        ? data.quickGuideBody
        : DEFAULT_USER_MANUAL_CONTENT.quickGuideBody,
    chapters: chapters.length > 0 ? chapters : DEFAULT_USER_MANUAL_CONTENT.chapters,
  };
}

function parseModuleVisibilityDoc(data: Record<string, unknown>): PublishedModulesMap {
  const raw =
    typeof data.publishedModules === 'object' && data.publishedModules !== null
      ? (data.publishedModules as Record<string, unknown>)
      : {};
  return {
    seismic:
      typeof raw.seismic === 'boolean' ? raw.seismic : DEFAULT_PUBLISHED_MODULES.seismic,
    wind: typeof raw.wind === 'boolean' ? raw.wind : DEFAULT_PUBLISHED_MODULES.wind,
    frame: typeof raw.frame === 'boolean' ? raw.frame : DEFAULT_PUBLISHED_MODULES.frame,
    fem3d: typeof raw.fem3d === 'boolean' ? raw.fem3d : DEFAULT_PUBLISHED_MODULES.fem3d,
    dynamics:
      typeof raw.dynamics === 'boolean' ? raw.dynamics : DEFAULT_PUBLISHED_MODULES.dynamics,
    shearwall:
      typeof raw.shearwall === 'boolean' ? raw.shearwall : DEFAULT_PUBLISHED_MODULES.shearwall,
    steel: typeof raw.steel === 'boolean' ? raw.steel : DEFAULT_PUBLISHED_MODULES.steel,
    pipe: typeof raw.pipe === 'boolean' ? raw.pipe : DEFAULT_PUBLISHED_MODULES.pipe,
    postcad:
      typeof raw.postcad === 'boolean' ? raw.postcad : DEFAULT_PUBLISHED_MODULES.postcad,
  };
}

export function sanitizeModuleVisibilityPayload(draft: PublishedModulesMap): {
  valid: boolean;
  error?: string;
  sanitized?: PublishedModulesMap;
} {
  if (
    typeof draft.seismic !== 'boolean' ||
    typeof draft.wind !== 'boolean' ||
    typeof draft.frame !== 'boolean' ||
    typeof draft.fem3d !== 'boolean' ||
    typeof draft.dynamics !== 'boolean' ||
    typeof draft.shearwall !== 'boolean' ||
    typeof draft.steel !== 'boolean' ||
    typeof draft.pipe !== 'boolean' ||
    typeof draft.postcad !== 'boolean'
  ) {
    return { valid: false, error: '模組上架狀態格式不正確，須為布林值。' };
  }
  return {
    valid: true,
    sanitized: {
      seismic: draft.seismic,
      wind: draft.wind,
      frame: draft.frame,
      fem3d: draft.fem3d,
      dynamics: draft.dynamics,
      shearwall: draft.shearwall,
      steel: draft.steel,
      pipe: draft.pipe,
      postcad: draft.postcad,
    },
  };
}

function parseModuleDescriptionEntry(
  raw: unknown,
  fallback: ModuleDescriptionEntry
): ModuleDescriptionEntry {
  if (typeof raw !== 'object' || raw === null) {
    return { ...fallback, capabilities: [...fallback.capabilities] };
  }
  const obj = raw as Record<string, unknown>;
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, MODULE_NAME_MAX_LENGTH)
      : fallback.name;
  const codeStandard =
    typeof obj.codeStandard === 'string' && obj.codeStandard.trim()
      ? obj.codeStandard.trim().slice(0, MODULE_STANDARD_MAX_LENGTH)
      : fallback.codeStandard;
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim().slice(0, MODULE_DESC_MAX_LENGTH)
      : fallback.description;
  const rawCaps = Array.isArray(obj.capabilities) ? obj.capabilities : [];
  const capabilities = rawCaps
    .map((item) => String(item ?? '').trim().slice(0, MODULE_CAPABILITY_MAX_LENGTH))
    .filter((item) => item.length > 0)
    .slice(0, MODULE_CAPABILITIES_MAX_ITEMS);

  return {
    name,
    codeStandard,
    description,
    capabilities: capabilities.length > 0 ? capabilities : [...fallback.capabilities],
  };
}

function parseModuleDescriptionsDoc(data: Record<string, unknown>): ModuleDescriptionsMap {
  const raw =
    typeof data.modules === 'object' && data.modules !== null
      ? (data.modules as Record<string, unknown>)
      : {};
  return {
    seismic: parseModuleDescriptionEntry(raw.seismic, DEFAULT_MODULE_DESCRIPTIONS.seismic),
    wind: parseModuleDescriptionEntry(raw.wind, DEFAULT_MODULE_DESCRIPTIONS.wind),
    frame: parseModuleDescriptionEntry(raw.frame, DEFAULT_MODULE_DESCRIPTIONS.frame),
    fem3d: parseModuleDescriptionEntry(raw.fem3d, DEFAULT_MODULE_DESCRIPTIONS.fem3d),
    dynamics: parseModuleDescriptionEntry(raw.dynamics, DEFAULT_MODULE_DESCRIPTIONS.dynamics),
    shearwall: parseModuleDescriptionEntry(raw.shearwall, DEFAULT_MODULE_DESCRIPTIONS.shearwall),
    steel: parseModuleDescriptionEntry(raw.steel, DEFAULT_MODULE_DESCRIPTIONS.steel),
    pipe: parseModuleDescriptionEntry(raw.pipe, DEFAULT_MODULE_DESCRIPTIONS.pipe),
    postcad: parseModuleDescriptionEntry(raw.postcad, DEFAULT_MODULE_DESCRIPTIONS.postcad),
  };
}

function loadCachedModuleDescriptions(): ModuleDescriptionsMap {
  try {
    const raw = localStorage.getItem(MODULE_DESCRIPTIONS_CACHE_KEY);
    if (!raw) return cloneModuleDescriptions(DEFAULT_MODULE_DESCRIPTIONS);
    const parsed = JSON.parse(raw) as unknown;
    return parseModuleDescriptionsDoc({ modules: parsed });
  } catch {
    return cloneModuleDescriptions(DEFAULT_MODULE_DESCRIPTIONS);
  }
}

export function sanitizeModuleDescriptionEntry(
  entry: ModuleDescriptionEntry,
  moduleLabel?: string
): {
  valid: boolean;
  error?: string;
  sanitized?: ModuleDescriptionEntry;
} {
  const prefix = moduleLabel ? `「${moduleLabel}」` : '';
  const name = (entry.name ?? '').trim().slice(0, MODULE_NAME_MAX_LENGTH);
  if (!name) {
    return { valid: false, error: `${prefix}請填寫模組名稱。` };
  }
  const codeStandard = (entry.codeStandard ?? '').trim().slice(0, MODULE_STANDARD_MAX_LENGTH);
  if (!codeStandard) {
    return { valid: false, error: `${prefix}請填寫規範依據或副標題。` };
  }
  const description = (entry.description ?? '').trim().slice(0, MODULE_DESC_MAX_LENGTH);
  if (!description) {
    return { valid: false, error: `${prefix}請填寫模組簡介說明。` };
  }
  const capabilities = (Array.isArray(entry.capabilities) ? entry.capabilities : [])
    .map((item) => String(item ?? '').trim().slice(0, MODULE_CAPABILITY_MAX_LENGTH))
    .filter((item) => item.length > 0)
    .slice(0, MODULE_CAPABILITIES_MAX_ITEMS);
  if (capabilities.length === 0) {
    return { valid: false, error: `${prefix}請至少填寫一項核心功能說明。` };
  }

  return {
    valid: true,
    sanitized: {
      name,
      codeStandard,
      description,
      capabilities,
    },
  };
}

export function sanitizeModuleDescriptionsPayload(draft: ModuleDescriptionsMap): {
  valid: boolean;
  error?: string;
  sanitized?: ModuleDescriptionsMap;
} {
  const sanitized = {} as ModuleDescriptionsMap;
  for (const mod of PLATFORM_MODULES) {
    const check = sanitizeModuleDescriptionEntry(draft[mod.id], `模組 ${mod.code}`);
    if (!check.valid || !check.sanitized) {
      return { valid: false, error: check.error };
    }
    sanitized[mod.id] = check.sanitized;
  }
  return { valid: true, sanitized };
}

export function sanitizeVersionInfoPayload(draft: VersionInfoContent): {
  valid: boolean;
  error?: string;
  sanitized?: VersionInfoContent;
} {
  const currentVersion = draft.currentVersion.trim().slice(0, VERSION_MAX_LENGTH);
  if (!VERSION_REGEX.test(currentVersion)) {
    return {
      valid: false,
      error: '目前版本號格式須為 v主版本.次版本.修訂號（例如 v1.0.0 或 v1.2.0-beta.1）。',
    };
  }
  const releaseDate = draft.releaseDate.trim();
  if (!DATE_REGEX.test(releaseDate)) {
    return {
      valid: false,
      error: '發佈日期格式須為 YYYY-MM-DD（例如 2026-11-30）。',
    };
  }
  const author = (draft.author ?? '').trim().slice(0, AUTHOR_MAX_LENGTH);
  const semverTitle = draft.semverTitle.trim().slice(0, SEMVER_TITLE_MAX_LENGTH);
  if (!semverTitle) {
    return { valid: false, error: '請填寫版號編碼規則標題。' };
  }
  const semverDescription = draft.semverDescription.trim().slice(0, SEMVER_DESC_MAX_LENGTH);

  if (!draft.changelog.length) {
    return { valid: false, error: '版本更新紀錄至少須保留一筆。' };
  }
  if (draft.changelog.length > CHANGELOG_MAX_ENTRIES) {
    return { valid: false, error: `版本更新紀錄最多支援 ${CHANGELOG_MAX_ENTRIES} 筆。` };
  }

  const changelog: VersionHistoryEntry[] = [];
  for (let i = 0; i < draft.changelog.length; i += 1) {
    const entry = draft.changelog[i];
    const ver = entry.version.trim().slice(0, VERSION_MAX_LENGTH);
    const dt = entry.date.trim();
    const summary = entry.summary.trim().slice(0, CHANGELOG_SUMMARY_MAX_LENGTH);
    if (!VERSION_REGEX.test(ver)) {
      return { valid: false, error: `第 ${i + 1} 筆紀錄之版號「${ver}」格式不符（需如 v1.1.0）。` };
    }
    if (!DATE_REGEX.test(dt)) {
      return { valid: false, error: `第 ${i + 1} 筆紀錄之日期「${dt}」格式不符（需為 YYYY-MM-DD）。` };
    }
    if (!summary) {
      return { valid: false, error: `第 ${i + 1} 筆紀錄（${ver}）請填寫版本摘要。` };
    }
    const changes = entry.changes
      .map((c) => c.trim().slice(0, CHANGELOG_CHANGE_MAX_LENGTH))
      .filter((c) => c.length > 0)
      .slice(0, CHANGELOG_CHANGES_MAX_ITEMS);

    changelog.push({ version: ver, date: dt, summary, changes });
  }

  return {
    valid: true,
    sanitized: {
      currentVersion,
      releaseDate,
      author,
      semverTitle,
      semverDescription,
      changelog,
    },
  };
}

export function sanitizeUserManualPayload(draft: UserManualContent): {
  valid: boolean;
  error?: string;
  sanitized?: UserManualContent;
} {
  const docTitle = draft.docTitle.trim().slice(0, MANUAL_TITLE_MAX_LENGTH);
  const docSubtitle = draft.docSubtitle.trim().slice(0, MANUAL_SUBTITLE_MAX_LENGTH);
  const systemName = draft.systemName.trim().slice(0, MANUAL_SYSTEM_NAME_MAX_LENGTH);
  const applicableCode = draft.applicableCode.trim().slice(0, MANUAL_CODE_MAX_LENGTH);
  const targetAudience = draft.targetAudience.trim().slice(0, MANUAL_AUDIENCE_MAX_LENGTH);
  const supportedPlatforms = draft.supportedPlatforms.trim().slice(0, MANUAL_PLATFORMS_MAX_LENGTH);
  const quickGuideTitle = draft.quickGuideTitle.trim().slice(0, MANUAL_QUICK_TITLE_MAX_LENGTH);
  const quickGuideBody = draft.quickGuideBody.trim().slice(0, MANUAL_QUICK_BODY_MAX_LENGTH);

  if (!docTitle || !docSubtitle || !systemName || !applicableCode || !targetAudience || !supportedPlatforms) {
    return { valid: false, error: '封面主標題、副標題與文件基本資訊欄位皆不可為空白。' };
  }
  if (!draft.chapters.length) {
    return { valid: false, error: '使用說明書至少須保留一個章節。' };
  }
  if (draft.chapters.length > MANUAL_CHAPTERS_MAX_COUNT) {
    return { valid: false, error: `使用說明書最多支援 ${MANUAL_CHAPTERS_MAX_COUNT} 個章節。` };
  }

  const chapters: ManualChapter[] = [];
  for (let i = 0; i < draft.chapters.length; i += 1) {
    const ch = draft.chapters[i];
    const cleanId = ch.id.replace(/[^a-zA-Z0-9_-]/g, '_') || `ch_${i + 1}`;
    const title = ch.title.trim().slice(0, MANUAL_CHAPTER_TITLE_MAX_LENGTH);
    const body = ch.body.slice(0, MANUAL_CHAPTER_BODY_MAX_LENGTH);
    if (!title) {
      return { valid: false, error: `第 ${i + 1} 個章節尚未填寫章節標題。` };
    }
    chapters.push({ id: cleanId.slice(0, 64), title, body });
  }

  return {
    valid: true,
    sanitized: {
      docTitle,
      docSubtitle,
      systemName,
      applicableCode,
      targetAudience,
      supportedPlatforms,
      quickGuideTitle,
      quickGuideBody,
      chapters,
    },
  };
}

export interface UseAppDocsResult {
  versionInfo: VersionInfoContent;
  userManual: UserManualContent;
  publishedModules: PublishedModulesMap;
  moduleDescriptions: ModuleDescriptionsMap;
  versionCustomized: boolean;
  manualCustomized: boolean;
  moduleVisibilityCustomized: boolean;
  moduleDescriptionsCustomized: boolean;
  moduleVisibilityReady: boolean;
  saveVersionInfo: (draft: VersionInfoContent) => Promise<void>;
  resetVersionInfo: () => Promise<void>;
  saveUserManual: (draft: UserManualContent) => Promise<void>;
  resetUserManual: () => Promise<void>;
  saveModuleVisibility: (draft: PublishedModulesMap) => Promise<void>;
  toggleModulePublished: (moduleId: ModuleId) => Promise<boolean>;
  resetModuleVisibility: () => Promise<void>;
  saveModuleDescriptions: (draft: ModuleDescriptionsMap) => Promise<void>;
  saveSingleModuleDescription: (
    moduleId: ModuleId,
    entry: ModuleDescriptionEntry
  ) => Promise<void>;
  resetModuleDescriptions: () => Promise<void>;
  resetSingleModuleDescription: (moduleId: ModuleId) => Promise<void>;
}

export function useAppDocs(): UseAppDocsResult {
  const { user, isAuthorized, isAdmin } = useAuth();
  const [versionInfo, setVersionInfo] = useState<VersionInfoContent>(() =>
    loadCached(VERSION_CACHE_KEY, DEFAULT_VERSION_INFO_CONTENT)
  );
  const [userManual, setUserManual] = useState<UserManualContent>(() =>
    loadCached(MANUAL_CACHE_KEY, DEFAULT_USER_MANUAL_CONTENT)
  );
  const [publishedModules, setPublishedModules] = useState<PublishedModulesMap>(() =>
    loadCached(MODULE_VISIBILITY_CACHE_KEY, DEFAULT_PUBLISHED_MODULES)
  );
  const [moduleDescriptions, setModuleDescriptions] = useState<ModuleDescriptionsMap>(() =>
    loadCachedModuleDescriptions()
  );
  const [versionCustomized, setVersionCustomized] = useState(false);
  const [manualCustomized, setManualCustomized] = useState(false);
  const [moduleVisibilityCustomized, setModuleVisibilityCustomized] = useState(false);
  const [moduleDescriptionsCustomized, setModuleDescriptionsCustomized] = useState(false);
  const [moduleVisibilityReady, setModuleVisibilityReady] = useState(false);

  useEffect(() => {
    if (!user || !isAuthorized) return;

    const versionRef = doc(db, 'app_settings', 'version_info');
    const unsubVersion = onSnapshot(
      versionRef,
      (snap) => {
        if (snap.exists()) {
          const parsed = parseVersionDoc(snap.data() as Record<string, unknown>);
          setVersionInfo(parsed);
          setVersionCustomized(true);
          saveCached(VERSION_CACHE_KEY, parsed);
        } else {
          setVersionInfo(DEFAULT_VERSION_INFO_CONTENT);
          setVersionCustomized(false);
          saveCached(VERSION_CACHE_KEY, DEFAULT_VERSION_INFO_CONTENT);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'app_settings/version_info');
        } catch {
          // Keep cached/default content gracefully on transient offline/permission error
        }
      }
    );

    const manualRef = doc(db, 'app_settings', 'user_manual');
    const unsubManual = onSnapshot(
      manualRef,
      (snap) => {
        if (snap.exists()) {
          const parsed = parseManualDoc(snap.data() as Record<string, unknown>);
          setUserManual(parsed);
          setManualCustomized(true);
          saveCached(MANUAL_CACHE_KEY, parsed);
        } else {
          setUserManual(DEFAULT_USER_MANUAL_CONTENT);
          setManualCustomized(false);
          saveCached(MANUAL_CACHE_KEY, DEFAULT_USER_MANUAL_CONTENT);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'app_settings/user_manual');
        } catch {
          // Keep cached/default content gracefully on transient offline/permission error
        }
      }
    );

    const moduleVisibilityRef = doc(db, 'app_settings', 'module_visibility');
    const unsubModuleVisibility = onSnapshot(
      moduleVisibilityRef,
      (snap) => {
        if (snap.exists()) {
          const parsed = parseModuleVisibilityDoc(snap.data() as Record<string, unknown>);
          setPublishedModules(parsed);
          setModuleVisibilityCustomized(true);
          saveCached(MODULE_VISIBILITY_CACHE_KEY, parsed);
        } else {
          setPublishedModules(DEFAULT_PUBLISHED_MODULES);
          setModuleVisibilityCustomized(false);
          saveCached(MODULE_VISIBILITY_CACHE_KEY, DEFAULT_PUBLISHED_MODULES);
        }
        setModuleVisibilityReady(true);
      },
      (error) => {
        setModuleVisibilityReady(true);
        try {
          handleFirestoreError(error, OperationType.GET, 'app_settings/module_visibility');
        } catch {
          // Keep cached/default visibility gracefully on transient offline/permission error
        }
      }
    );

    const moduleDescriptionsRef = doc(db, 'app_settings', 'module_descriptions');
    const unsubModuleDescriptions = onSnapshot(
      moduleDescriptionsRef,
      (snap) => {
        if (snap.exists()) {
          const parsed = parseModuleDescriptionsDoc(snap.data() as Record<string, unknown>);
          setModuleDescriptions(parsed);
          setModuleDescriptionsCustomized(true);
          saveCached(MODULE_DESCRIPTIONS_CACHE_KEY, parsed);
        } else {
          const defaults = cloneModuleDescriptions(DEFAULT_MODULE_DESCRIPTIONS);
          setModuleDescriptions(defaults);
          setModuleDescriptionsCustomized(false);
          saveCached(MODULE_DESCRIPTIONS_CACHE_KEY, defaults);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'app_settings/module_descriptions');
        } catch {
          // Keep cached/default descriptions gracefully on transient offline/permission error
        }
      }
    );

    return () => {
      unsubVersion();
      unsubManual();
      unsubModuleVisibility();
      unsubModuleDescriptions();
    };
  }, [user, isAuthorized]);

  const saveVersionInfo = useCallback(
    async (draft: VersionInfoContent) => {
      if (!user || !isAdmin) {
        throw new Error('僅管理員可儲存版本說明設定。');
      }
      const check = sanitizeVersionInfoPayload(draft);
      if (!check.valid || !check.sanitized) {
        throw new Error(check.error || '版本說明格式驗證失敗。');
      }

      const path = 'app_settings/version_info';
      const ref = doc(db, 'app_settings', 'version_info');
      const payload = {
        ...check.sanitized,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      };

      let opType = versionCustomized ? OperationType.UPDATE : OperationType.CREATE;
      try {
        const existingSnap = await getDoc(ref);
        const docExists = existingSnap.exists();
        opType = docExists ? OperationType.UPDATE : OperationType.CREATE;
        if (docExists) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        setVersionInfo(check.sanitized);
        setVersionCustomized(true);
        saveCached(VERSION_CACHE_KEY, check.sanitized);
      } catch (error) {
        handleFirestoreError(error, opType, path);
      }
    },
    [user, isAdmin, versionCustomized]
  );

  const resetVersionInfo = useCallback(async () => {
    if (!user || !isAdmin) {
      throw new Error('僅管理員可還原版本說明預設值。');
    }
    const path = 'app_settings/version_info';
    try {
      if (versionCustomized) {
        await deleteDoc(doc(db, 'app_settings', 'version_info'));
      }
      setVersionInfo(DEFAULT_VERSION_INFO_CONTENT);
      setVersionCustomized(false);
      saveCached(VERSION_CACHE_KEY, DEFAULT_VERSION_INFO_CONTENT);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }, [user, isAdmin, versionCustomized]);

  const saveUserManual = useCallback(
    async (draft: UserManualContent) => {
      if (!user || !isAdmin) {
        throw new Error('僅管理員可儲存 APP 使用說明書內容。');
      }
      const check = sanitizeUserManualPayload(draft);
      if (!check.valid || !check.sanitized) {
        throw new Error(check.error || '使用說明書格式驗證失敗。');
      }

      const path = 'app_settings/user_manual';
      const ref = doc(db, 'app_settings', 'user_manual');
      const payload = {
        ...check.sanitized,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      };

      let opType = manualCustomized ? OperationType.UPDATE : OperationType.CREATE;
      try {
        const existingSnap = await getDoc(ref);
        const docExists = existingSnap.exists();
        opType = docExists ? OperationType.UPDATE : OperationType.CREATE;
        if (docExists) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        setUserManual(check.sanitized);
        setManualCustomized(true);
        saveCached(MANUAL_CACHE_KEY, check.sanitized);
      } catch (error) {
        handleFirestoreError(error, opType, path);
      }
    },
    [user, isAdmin, manualCustomized]
  );

  const resetUserManual = useCallback(async () => {
    if (!user || !isAdmin) {
      throw new Error('僅管理員可還原使用說明書預設內容。');
    }
    const path = 'app_settings/user_manual';
    try {
      if (manualCustomized) {
        await deleteDoc(doc(db, 'app_settings', 'user_manual'));
      }
      setUserManual(DEFAULT_USER_MANUAL_CONTENT);
      setManualCustomized(false);
      saveCached(MANUAL_CACHE_KEY, DEFAULT_USER_MANUAL_CONTENT);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }, [user, isAdmin, manualCustomized]);

  const saveModuleVisibility = useCallback(
    async (draft: PublishedModulesMap) => {
      if (!user || !isAdmin) {
        throw new Error('僅管理員可調整模組上架／下架設定。');
      }
      const check = sanitizeModuleVisibilityPayload(draft);
      if (!check.valid || !check.sanitized) {
        throw new Error(check.error || '模組上架設定驗證失敗。');
      }

      const path = 'app_settings/module_visibility';
      const ref = doc(db, 'app_settings', 'module_visibility');
      const payload = {
        publishedModules: check.sanitized,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      };

      let opType = moduleVisibilityCustomized ? OperationType.UPDATE : OperationType.CREATE;
      try {
        const existingSnap = await getDoc(ref);
        const docExists = existingSnap.exists();
        const existingData = docExists ? existingSnap.data() : null;
        const allowedKeys = ['publishedModules', 'updatedByUid', 'createdAt', 'updatedAt'];
        const hasValidExistingShape =
          Boolean(existingData) &&
          existingData?.createdAt instanceof Timestamp &&
          Object.keys(existingData).every((k) => allowedKeys.includes(k));

        if (docExists && hasValidExistingShape) {
          opType = OperationType.UPDATE;
          await updateDoc(ref, payload);
        } else {
          if (docExists) {
            opType = OperationType.DELETE;
            await deleteDoc(ref);
          }
          opType = OperationType.CREATE;
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        setPublishedModules(check.sanitized);
        setModuleVisibilityCustomized(true);
        saveCached(MODULE_VISIBILITY_CACHE_KEY, check.sanitized);
      } catch (error) {
        handleFirestoreError(error, opType, path);
      }
    },
    [user, isAdmin, moduleVisibilityCustomized]
  );

  const toggleModulePublished = useCallback(
    async (moduleId: ModuleId): Promise<boolean> => {
      const nextValue = !publishedModules[moduleId];
      const nextMap: PublishedModulesMap = {
        ...publishedModules,
        [moduleId]: nextValue,
      };
      await saveModuleVisibility(nextMap);
      return nextValue;
    },
    [publishedModules, saveModuleVisibility]
  );

  const resetModuleVisibility = useCallback(async () => {
    if (!user || !isAdmin) {
      throw new Error('僅管理員可還原模組上架預設值。');
    }
    const path = 'app_settings/module_visibility';
    try {
      if (moduleVisibilityCustomized) {
        await deleteDoc(doc(db, 'app_settings', 'module_visibility'));
      }
      setPublishedModules(DEFAULT_PUBLISHED_MODULES);
      setModuleVisibilityCustomized(false);
      saveCached(MODULE_VISIBILITY_CACHE_KEY, DEFAULT_PUBLISHED_MODULES);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }, [user, isAdmin, moduleVisibilityCustomized]);

  const saveModuleDescriptions = useCallback(
    async (draft: ModuleDescriptionsMap) => {
      if (!user || !isAdmin) {
        throw new Error('僅管理員可編輯各模組說明。');
      }
      const check = sanitizeModuleDescriptionsPayload(draft);
      if (!check.valid || !check.sanitized) {
        throw new Error(check.error || '模組說明格式驗證失敗。');
      }

      const path = 'app_settings/module_descriptions';
      const ref = doc(db, 'app_settings', 'module_descriptions');
      const payload = {
        modules: check.sanitized,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      };

      let opType = moduleDescriptionsCustomized ? OperationType.UPDATE : OperationType.CREATE;
      try {
        const existingSnap = await getDoc(ref);
        const docExists = existingSnap.exists();
        const existingData = docExists ? existingSnap.data() : null;
        const allowedKeys = ['modules', 'updatedByUid', 'createdAt', 'updatedAt'];
        const hasValidExistingShape =
          Boolean(existingData) &&
          existingData?.createdAt instanceof Timestamp &&
          Object.keys(existingData).every((k) => allowedKeys.includes(k));

        if (docExists && hasValidExistingShape) {
          opType = OperationType.UPDATE;
          await updateDoc(ref, payload);
        } else {
          if (docExists) {
            opType = OperationType.DELETE;
            await deleteDoc(ref);
          }
          opType = OperationType.CREATE;
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        setModuleDescriptions(check.sanitized);
        setModuleDescriptionsCustomized(true);
        saveCached(MODULE_DESCRIPTIONS_CACHE_KEY, check.sanitized);
      } catch (error) {
        handleFirestoreError(error, opType, path);
      }
    },
    [user, isAdmin, moduleDescriptionsCustomized]
  );

  const saveSingleModuleDescription = useCallback(
    async (moduleId: ModuleId, entry: ModuleDescriptionEntry) => {
      const mod = PLATFORM_MODULES.find((m) => m.id === moduleId);
      const check = sanitizeModuleDescriptionEntry(
        entry,
        mod ? `模組 ${mod.code}` : moduleId
      );
      if (!check.valid || !check.sanitized) {
        throw new Error(check.error || '模組說明格式驗證失敗。');
      }
      const nextMap: ModuleDescriptionsMap = {
        ...cloneModuleDescriptions(moduleDescriptions),
        [moduleId]: check.sanitized,
      };
      await saveModuleDescriptions(nextMap);
    },
    [moduleDescriptions, saveModuleDescriptions]
  );

  const resetModuleDescriptions = useCallback(async () => {
    if (!user || !isAdmin) {
      throw new Error('僅管理員可還原模組說明預設內容。');
    }
    const path = 'app_settings/module_descriptions';
    try {
      if (moduleDescriptionsCustomized) {
        await deleteDoc(doc(db, 'app_settings', 'module_descriptions'));
      }
      const defaults = cloneModuleDescriptions(DEFAULT_MODULE_DESCRIPTIONS);
      setModuleDescriptions(defaults);
      setModuleDescriptionsCustomized(false);
      saveCached(MODULE_DESCRIPTIONS_CACHE_KEY, defaults);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }, [user, isAdmin, moduleDescriptionsCustomized]);

  const resetSingleModuleDescription = useCallback(
    async (moduleId: ModuleId) => {
      if (!user || !isAdmin) {
        throw new Error('僅管理員可還原模組說明預設內容。');
      }
      const nextMap: ModuleDescriptionsMap = {
        ...cloneModuleDescriptions(moduleDescriptions),
        [moduleId]: {
          ...DEFAULT_MODULE_DESCRIPTIONS[moduleId],
          capabilities: [...DEFAULT_MODULE_DESCRIPTIONS[moduleId].capabilities],
        },
      };
      const anyStillCustomized = PLATFORM_MODULES.some((m) =>
        isModuleDescriptionDifferentFromDefault(m.id, nextMap[m.id])
      );
      if (!anyStillCustomized) {
        await resetModuleDescriptions();
      } else {
        await saveModuleDescriptions(nextMap);
      }
    },
    [user, isAdmin, moduleDescriptions, resetModuleDescriptions, saveModuleDescriptions]
  );

  return {
    versionInfo,
    userManual,
    publishedModules,
    moduleDescriptions,
    versionCustomized,
    manualCustomized,
    moduleVisibilityCustomized,
    moduleDescriptionsCustomized,
    moduleVisibilityReady,
    saveVersionInfo,
    resetVersionInfo,
    saveUserManual,
    resetUserManual,
    saveModuleVisibility,
    toggleModulePublished,
    resetModuleVisibility,
    saveModuleDescriptions,
    saveSingleModuleDescription,
    resetModuleDescriptions,
    resetSingleModuleDescription,
  };
}
