import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FileUp,
  FolderOpen,
  Loader2,
  RotateCcw,
  Save,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { LocalSnapshot, MidasRebarSortMode, StructuralModel } from '../types/structural';
import {
  AccdbInspection,
  ETABS_UNIT_SYSTEMS,
  EtabsUnitSystem,
  inspectEtabsAccdb,
  parseEtabsAccdbToModel,
} from '../utils/etabsAccdbParser';
import {
  deleteLocalSnapshot,
  downloadTextFile,
  loadLocalSnapshots,
  parseEtabsDriftCsvOverlay,
  saveLocalSnapshot,
  validateStructuralModel,
} from '../utils/etabsBridge';

import {
  applyMidasApiTableJsonToModel,
  applyMidasResultCsvToModel,
  decodeMidasText,
  detectMidasResultCsvKind,
  extractTextFromMidasExcel,
  fetchMidasApiBeamForces,
  generateMidasForceTemplateCsv,
  inspectMidasFile,
  isMidasApiTableJson,
  MIDAS_API_PYTHON_SCRIPT,
  MidasInspection,
  parseMidasFileToModel,
  probeMidasFile,
} from '../utils/midasGenParser';

export type BridgeModalTab = 'import' | 'midasForce' | 'models';

interface StagedAccdb {
  bytes: ArrayBuffer;
  inspection: AccdbInspection;
}

interface StagedMidas {
  bytes: ArrayBuffer;
  inspection: MidasInspection;
  overlayResult?: { text: string; fileName: string; kindLabel: string };
}

interface EtabsBridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentModel: StructuralModel | null;
  onLoadModel: (
    model: StructuralModel,
    toastMessage: string,
    options?: { midasRebarSortMode?: MidasRebarSortMode }
  ) => void;
  initialTab?: BridgeModalTab;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const EtabsBridgeModal: React.FC<EtabsBridgeModalProps> = ({
  isOpen,
  onClose,
  currentModel,
  onLoadModel,
  initialTab = 'import',
}) => {
  const [activeTab, setActiveTab] = useState<BridgeModalTab>(initialTab);

  // Midas Gen Beam & Column Force extraction state
  const [pastedForceText, setPastedForceText] = useState('');
  const [midasForceUnit, setMidasForceUnit] = useState<EtabsUnitSystem>('tf_m');
  const [midasForceError, setMidasForceError] = useState<string | null>(null);
  const [midasApiUrl, setMidasApiUrl] = useState('https://moa-engineers.midasit.com:443/gen');
  const [midasApiKey, setMidasApiKey] = useState('');
  const [midasApiCases, setMidasApiCases] = useState('');
  const [fetchingMidasApi, setFetchingMidasApi] = useState(false);
  const [copiedMidasCmd, setCopiedMidasCmd] = useState(false);
  const [showMidasScriptPreview, setShowMidasScriptPreview] = useState(false);

  const [importError, setImportError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [inspectingAccdb, setInspectingAccdb] = useState(false);
  const [parsingAccdb, setParsingAccdb] = useState(false);
  const [stagedAccdb, setStagedAccdb] = useState<StagedAccdb | null>(null);
  const [stagedMidas, setStagedMidas] = useState<StagedMidas | null>(null);
  const [selectedMidasSortMode, setSelectedMidasSortMode] =
    useState<MidasRebarSortMode>('property');
  const [selectedUnit, setSelectedUnit] = useState<EtabsUnitSystem>('tf_m');
  const [selectedCases, setSelectedCases] = useState<string[]>([]);
  const [showSchemaDiag, setShowSchemaDiag] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const midasOverlayInputRef = useRef<HTMLInputElement | null>(null);
  const midasForceFileInputRef = useRef<HTMLInputElement | null>(null);

  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>(() => loadLocalSnapshots());

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setMidasForceError(null);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const midasCliCmd = 'pip install requests && python midas_force_extractor.py --key YOUR_MAPI_KEY';

  const handleExportCurrentModelJson = () => {
    if (!currentModel) return;
    downloadTextFile(
      `${currentModel.metadata.id}_model.json`,
      JSON.stringify(currentModel, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const clearStagedImport = () => {
    setStagedAccdb(null);
    setStagedMidas(null);
    setSelectedCases([]);
    setShowSchemaDiag(false);
    setImportError(null);
  };

  const processUploadedFile = async (file: File) => {
    setImportError(null);
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.accdb') || lowerName.endsWith('.mdb')) {
      setInspectingAccdb(true);
      setStagedAccdb(null);
      setStagedMidas(null);
      try {
        const buffer = await file.arrayBuffer();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
        const inspection = inspectEtabsAccdb(buffer, file.name);
        setStagedAccdb({ bytes: buffer, inspection });
        setSelectedUnit(inspection.detectedUnits);
        setSelectedCases(inspection.recommendedCases);
      } catch (err) {
        setImportError(
          err instanceof Error
            ? `無法讀取 Access 資料庫：${err.message}`
            : '解析 .accdb / .mdb 檔案失敗，請確認檔案未加密且為 ETABS 匯出之標準 Access 資料庫。'
        );
      } finally {
        setInspectingAccdb(false);
      }
      return;
    }

    if (
      lowerName.endsWith('.mgn') ||
      lowerName.endsWith('.mgt') ||
      lowerName.endsWith('.mct') ||
      lowerName.endsWith('.mgb')
    ) {
      setInspectingAccdb(true);
      setStagedAccdb(null);
      setStagedMidas(null);
      try {
        const buffer = await file.arrayBuffer();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
        const probe = probeMidasFile(buffer, file.name);

        if (probe.kind === 'access-db') {
          const inspection = inspectEtabsAccdb(buffer, file.name);
          setStagedAccdb({ bytes: buffer, inspection });
          setSelectedUnit(inspection.detectedUnits);
          setSelectedCases(inspection.recommendedCases);
          return;
        }
        if (probe.kind === 'json-text') {
          const { text } = decodeMidasText(buffer);
          const validated = validateStructuralModel(JSON.parse(text), 'json');
          onLoadModel(validated, `已成功載入模型檔案「${validated.metadata.name}」`);
          onClose();
          return;
        }
        if (probe.kind === 'proprietary-binary') {
          setImportError(probe.guidance);
          return;
        }

        const inspection = inspectMidasFile(buffer, file.name);
        setStagedMidas({ bytes: buffer, inspection });
        setSelectedMidasSortMode(
          (inspection.beamSectRebarDesignCount || 0) + (inspection.columnSectRebarDesignCount || 0) > 0
            ? 'property'
            : 'member'
        );
        setSelectedUnit(inspection.detectedUnits);
      } catch (err) {
        setImportError(
          err instanceof Error
            ? `無法解析 Midas Gen 檔案：${err.message}`
            : '解析 Midas Gen (.mgn / .mgt) 檔案失敗，請確認檔案格式正確。'
        );
      } finally {
        setInspectingAccdb(false);
      }
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        if (!currentModel) {
          setImportError('請先匯入 ETABS (.accdb / .mdb) 或 Midas Gen (.mgn / .mgt) 結構模型後，再疊加內力 Excel 報表。');
          return;
        }
        const { text } = extractTextFromMidasExcel(buffer);
        const res = applyMidasResultCsvToModel(text, currentModel, file.name, midasForceUnit);
        const detail =
          res.kind === 'beamForce'
            ? `梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
            : res.kind === 'storyDrift'
              ? '層間位移角'
              : '樓層剪力';
        onLoadModel(res.model, `已從 Excel 匯入 Midas Gen ${detail} (${file.name})`);
        onClose();
        return;
      }

      const { text } = decodeMidasText(buffer);
      if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
        if (!currentModel) {
          setImportError('請先匯入 ETABS (.accdb / .mdb) 或 Midas Gen (.mgn / .mgt) 結構模型後，再疊加內力或層間位移 CSV。');
          return;
        }
        const midasKind = detectMidasResultCsvKind(text);
        if (midasKind !== 'unknown') {
          const res = applyMidasResultCsvToModel(text, currentModel, file.name, midasForceUnit);
          const kindName =
            res.kind === 'beamForce'
              ? `梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
              : res.kind === 'storyDrift'
                ? '層間位移角'
                : '樓層剪力';
          onLoadModel(res.model, `已疊加 Midas Gen ${kindName} (${file.name})`);
          onClose();
          return;
        }
        const updated = parseEtabsDriftCsvOverlay(text, currentModel, file.name);
        onLoadModel(updated, `已匯入 ETABS CSV 層間位移數據 (${file.name})`);
        onClose();
      } else {
        const parsed = JSON.parse(text);
        if (isMidasApiTableJson(parsed)) {
          if (!currentModel) {
            setImportError('請先匯入 Midas Gen (.mgn / .mgt) 結構模型後，再疊加 Midas API 內力 JSON。');
            return;
          }
          const res = applyMidasApiTableJsonToModel(parsed, currentModel, file.name, midasForceUnit);
          onLoadModel(
            res.model,
            `已從 Midas API JSON 匯入梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
          );
          onClose();
          return;
        }
        const validated = validateStructuralModel(parsed, 'json');
        onLoadModel(validated, `已成功載入模型檔案「${validated.metadata.name}」`);
        onClose();
      }
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : '解析檔案失敗，請確認格式符合 Midas Gen (.mgn/.mgt/內力 Excel/CSV)、ETABS (.accdb/.mdb) 或 JSON 規範。'
      );
    }
  };

  const handleAttachMidasOverlay = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !stagedMidas) return;
    setImportError(null);
    try {
      const buf = await file.arrayBuffer();
      const lower = file.name.toLowerCase();
      let text = '';
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        text = extractTextFromMidasExcel(buf).text;
      } else {
        text = decodeMidasText(buf).text;
      }
      const kind = detectMidasResultCsvKind(text);
      if (kind === 'unknown') {
        setImportError(
          '附加報表未偵測到 Midas Beam Force / Story Drift / Story Shear 欄位（需含 Elem/元素、Axial/軸力、Moment-y/彎矩 或 Story/Drift）。'
        );
        return;
      }
      const kindLabel =
        kind === 'beamForce'
          ? 'Beam Force 梁柱內力表'
          : kind === 'storyDrift'
            ? 'Story Drift 層間位移表'
            : 'Story Shear 樓層剪力表';
      setStagedMidas({
        ...stagedMidas,
        overlayResult: { text, fileName: file.name, kindLabel },
      });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '讀取 Midas 結果報表失敗。');
    }
  };

  const handleApplyPastedMidasForce = () => {
    setMidasForceError(null);
    if (!currentModel) {
      setMidasForceError('請先於「匯入模型檔案」分頁匯入 Midas Gen (.mgn / .mgt) 結構模型，再貼上梁柱內力。');
      return;
    }
    if (!pastedForceText.trim()) {
      setMidasForceError('請先從 Midas Gen 內力表 (Results → Result Tables → Beam → Force) 複製資料並貼上至上方欄位。');
      return;
    }
    try {
      const trimmed = pastedForceText.trim();
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        if (isMidasApiTableJson(parsed)) {
          const res = applyMidasApiTableJsonToModel(parsed, currentModel, '剪貼簿 JSON', midasForceUnit);
          onLoadModel(
            res.model,
            `已套用 Midas API 梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
          );
          setPastedForceText('');
          onClose();
          return;
        }
      }
      const res = applyMidasResultCsvToModel(trimmed, currentModel, 'Midas 表格貼上', midasForceUnit);
      const detail =
        res.kind === 'beamForce'
          ? `${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況`
          : `${res.rowsProcessed} 筆樓層數據`;
      onLoadModel(res.model, `已成功載入 Midas Gen 梁柱內力（${detail}）`);
      setPastedForceText('');
      onClose();
    } catch (err) {
      setMidasForceError(err instanceof Error ? err.message : '解析貼上的 Midas 內力表失敗。');
    }
  };

  const handleMidasForceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMidasForceError(null);
    if (!currentModel) {
      setMidasForceError('請先於「匯入模型檔案」分頁匯入 Midas Gen (.mgn / .mgt) 結構模型，再匯入梁柱內力檔案。');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const { text } = extractTextFromMidasExcel(buf);
        const res = applyMidasResultCsvToModel(text, currentModel, file.name, midasForceUnit);
        onLoadModel(
          res.model,
          `已從 Excel 載入 Midas 梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
        );
        onClose();
        return;
      }
      const { text } = decodeMidasText(buf);
      if (lower.endsWith('.json')) {
        const parsed = JSON.parse(text);
        const res = applyMidasApiTableJsonToModel(parsed, currentModel, file.name, midasForceUnit);
        onLoadModel(
          res.model,
          `已從 API JSON 載入 Midas 梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
        );
        onClose();
        return;
      }
      const res = applyMidasResultCsvToModel(text, currentModel, file.name, midasForceUnit);
      onLoadModel(
        res.model,
        `已載入 Midas 梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
      );
      onClose();
    } catch (err) {
      setMidasForceError(err instanceof Error ? err.message : '匯入 Midas 內力檔案失敗。');
    }
  };

  const handleFetchMidasApiForces = async () => {
    if (!currentModel) {
      setMidasForceError('請先匯入 Midas Gen (.mgn / .mgt) 結構模型，再連線擷取梁柱內力。');
      return;
    }
    setFetchingMidasApi(true);
    setMidasForceError(null);
    try {
      const cases = midasApiCases
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const rawJson = await fetchMidasApiBeamForces(midasApiUrl, midasApiKey, cases);
      const res = applyMidasApiTableJsonToModel(rawJson, currentModel, 'Midas Open API', midasForceUnit);
      onLoadModel(
        res.model,
        `已由 Midas Open API 擷取梁柱內力（${res.matchedBeams} 梁 · ${res.matchedColumns} 柱 · ${res.loadCaseCount} 組工況）`
      );
      onClose();
    } catch (err) {
      setMidasForceError(err instanceof Error ? err.message : '無法從 Midas Gen Open API 擷取內力。');
    } finally {
      setFetchingMidasApi(false);
    }
  };

  const handleDownloadMidasApiScript = () => {
    downloadTextFile('midas_force_extractor.py', MIDAS_API_PYTHON_SCRIPT, 'text/x-python;charset=utf-8');
  };

  const handleDownloadMidasForceTemplate = () => {
    if (!currentModel) return;
    const csv = generateMidasForceTemplateCsv(currentModel);
    downloadTextFile(
      `${currentModel.metadata.id}_midas_beam_column_forces.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const handleCopyMidasCliCommand = async () => {
    try {
      await navigator.clipboard.writeText(midasCliCmd);
      setCopiedMidasCmd(true);
      window.setTimeout(() => setCopiedMidasCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleConfirmImportMidas = () => {
    if (!stagedMidas) return;
    setParsingAccdb(true);
    setImportError(null);

    window.setTimeout(() => {
      try {
        const { model, diagnostics } = parseMidasFileToModel(
          stagedMidas.bytes,
          stagedMidas.inspection.fileName,
          selectedUnit,
          stagedMidas.overlayResult
            ? {
                text: stagedMidas.overlayResult.text,
                fileName: stagedMidas.overlayResult.fileName,
                unitSystem: selectedUnit,
              }
            : undefined
        );
        const sortLabel =
          selectedMidasSortMode === 'property'
            ? 'Sorted by Property (依斷面)'
            : 'Sorted by Member (依構件)';
        const rebarPart =
          diagnostics.rebarMatchedFrames > 0
            ? ` · ${diagnostics.rebarMatchedFrames} 筆配筋 (${sortLabel})`
            : '';
        const forcePart =
          diagnostics.matchedForceFrames > 0
            ? ` · ${diagnostics.matchedForceFrames} 桿件內力`
            : '';
        onLoadModel(
          model,
          `已從 Midas Gen 載入「${model.metadata.name}」（${diagnostics.storyCount} 層 · ${diagnostics.beamCount} 梁 · ${diagnostics.columnCount} 柱${rebarPart}${forcePart}）`,
          { midasRebarSortMode: selectedMidasSortMode }
        );
        setStagedMidas(null);
        onClose();
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : '轉換 Midas Gen (.mgn / .mgt) 模型時發生錯誤。'
        );
      } finally {
        setParsingAccdb(false);
      }
    }, 30);
  };

  const handleCopyMidasDiagnostics = async () => {
    if (!stagedMidas) return;
    const insp = stagedMidas.inspection;
    const lines = [
      `File: ${insp.fileName} (${formatFileSize(insp.fileSizeBytes)})`,
      `Format: ${insp.fileFormat} | Encoding: ${insp.encoding}`,
      `Design Code: ${insp.designCode || 'N/A'} | Material: ${insp.materialSummary || 'N/A'}`,
      `Model: Nodes=${insp.nodeCount}, Elements=${insp.elementCount}, Beams=${insp.beamMemberCount}, Columns=${insp.columnMemberCount}, Floors=${insp.storyCount}`,
      `Rebar DesignDB: RcDesignBeam=${insp.beamRebarDesignCount}, RcDesignColumn=${insp.columnRebarDesignCount}`,
      `--- Tables (${insp.tables.length}) ---`,
      ...insp.tables.map((t) => `[${t.database}] ${t.tableName}: ${t.recordCount} records`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyAccdbDiagnostics = async () => {
    if (!stagedAccdb) return;
    const insp = stagedAccdb.inspection;
    const lines = [
      `File: ${insp.fileName} (${formatFileSize(insp.fileSizeBytes)})`,
      `Version: ${insp.etabsVersionHint || 'Unknown'}`,
      `Detected Units: ${insp.detectedUnits} (${insp.detectedUnitNote})`,
      `All Tables (${insp.allTableNames.length}): ${insp.allTableNames.join(', ')}`,
      `--- Matched Tables ---`,
      ...insp.detectedTables.map(
        (t) => `[${t.role}] ${t.tableName} (${t.rowCount} rows) | Cols: ${t.columns.join(', ')}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleConfirmImportAccdb = () => {
    if (!stagedAccdb) return;
    setParsingAccdb(true);
    setImportError(null);

    window.setTimeout(() => {
      try {
        const casesArg =
          stagedAccdb.inspection.availableCases.length > 0 && selectedCases.length > 0
            ? selectedCases
            : undefined;
        const { model, diagnostics } = parseEtabsAccdbToModel(
          stagedAccdb.bytes,
          stagedAccdb.inspection.fileName,
          selectedUnit,
          casesArg
        );
        const wallPart = diagnostics.wallCount > 0 ? ` · ${diagnostics.wallCount} 牆` : '';
        const designPart =
          diagnostics.etabsDesignBeamCount + diagnostics.etabsDesignColumnCount > 0
            ? ` · ACI 設計 ${diagnostics.etabsDesignBeamCount} 梁/${diagnostics.etabsDesignColumnCount} 柱`
            : '';
        const warnPart =
          diagnostics.skippedMissingNode > 0
            ? `（略過 ${diagnostics.skippedMissingNode} 筆缺節點桿件）`
            : '';
        onLoadModel(
          model,
          `已從 ACCDB 載入「${model.metadata.name}」（${model.stories.length} 層 · ${diagnostics.beamCount} 梁 · ${diagnostics.columnCount} 柱${wallPart}${designPart}）${warnPart}`
        );
        setStagedAccdb(null);
        onClose();
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : '轉換 ETABS ACCDB 模型時發生錯誤，請確認資料表內容。'
        );
      } finally {
        setParsingAccdb(false);
      }
    }, 30);
  };

  const toggleLoadCase = (caseName: string) => {
    setSelectedCases((prev) =>
      prev.includes(caseName) ? prev.filter((c) => c !== caseName) : [...prev, caseName]
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processUploadedFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processUploadedFile(file);
  };

  const handleSaveSnapshot = () => {
    if (!currentModel) return;
    const next = saveLocalSnapshot(currentModel);
    setSnapshots(next);
  };

  const handleDeleteSnapshot = (id: string) => {
    setSnapshots(deleteLocalSnapshot(id));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="匯入 ETABS ACCDB 與模型管理"
    >
      <div className="w-full max-w-2xl rounded-lg bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              匯入結構模型 (ETABS / Midas Gen)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              本機瀏覽器直接解析 Midas Gen (.mgn 配筋與模型 / .mgt / 內力表) 與 ETABS (.accdb / .mdb)，亦支援 JSON 與 CSV 匯入
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            aria-label="關閉視窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Segmented Tabs */}
        <div className="px-5 pt-3 border-b border-slate-800 flex items-center gap-5 text-xs font-medium overflow-x-auto">
          {(
            [
              ['import', '匯入模型檔案', FileUp],
              ['midasForce', 'Midas 梁柱內力', ClipboardPaste],
              ['models', '本機快照', Database],
            ] as Array<[BridgeModalTab, string, React.ComponentType<{ className?: string }>]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 pb-3 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'border-sky-400 text-sky-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {activeTab === 'midasForce' && (
            <div className="space-y-4">
              {/* Key Engineering Clarification Banner */}
              <div className="rounded-lg bg-sky-500/10 border border-sky-500/35 px-4 py-3 space-y-1.5 text-xs">
                <div className="font-semibold text-sky-300">
                  如何從 Midas Gen 一次取得所有「梁、柱」內力？
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  在 Midas Gen 中，<strong className="text-slate-100">梁 (Beam) 與柱 (Column) 同屬 Beam 元素</strong>。
                  開啟已分析模型後，點選{' '}
                  <span className="font-mono text-sky-300">Results → Result Tables → Beam → Force</span>{' '}
                  並勾選欲檢核的載重工況/組合，即可一次取得全部梁與柱的{' '}
                  <span className="font-mono text-slate-200">Axial (P), Shear-y/z (V), Moment-y/z (M)</span>。
                </p>
                <div className="text-[11px] font-mono text-slate-400 pt-0.5">
                  {currentModel ? (
                    <>
                      目前目標模型：{currentModel.metadata.name}（
                      {currentModel.frames.filter((f) => f.type === 'beam').length} 梁 ·{' '}
                      {currentModel.frames.filter((f) => f.type === 'column').length} 柱）
                    </>
                  ) : (
                    <span className="text-amber-300">
                      尚未載入目標模型：請先於「匯入模型檔案」分頁匯入 Midas Gen (.mgn / .mgt) 結構模型後再疊加內力。
                    </span>
                  )}
                </div>
              </div>

              {/* Method 1: Clipboard Paste (Ctrl+C -> Ctrl+V) or Excel/CSV Upload */}
              <div className="rounded-lg bg-[#090d16] border border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-100">
                      方式 A：直接複製貼上 (Ctrl+C → Ctrl+V) 或匯入 Excel (.xlsx / .xls) / CSV
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      支援英文與中/繁體 Midas Gen 報表欄位（Elem/元素、Load/載重、Part/位置、Axial/軸力、Shear-z/剪力、Moment-y/彎矩）
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => midasForceFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-sky-300 hover:bg-slate-700 transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>匯入 .xlsx / .csv</span>
                    </button>
                    <button
                      type="button"
                      disabled={!currentModel}
                      onClick={handleDownloadMidasForceTemplate}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800/80 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                      title={
                        currentModel
                          ? '產生符合目前模型元素編號的內力 CSV 格式檔'
                          : '請先匯入結構模型後再下載內力格式檔'
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>內力 CSV 格式</span>
                    </button>
                    <input
                      ref={midasForceFileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv,.txt,.json"
                      onChange={handleMidasForceFileUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                <textarea
                  rows={5}
                  value={pastedForceText}
                  onChange={(e) => setPastedForceText(e.target.value)}
                  placeholder={`在 Midas Gen「Beam Force」表格中按 Ctrl+A、Ctrl+C，直接貼上於此處（含標題列）...\n範例：\nElem\tLoad\tPart\tAxial\tShear-y\tShear-z\tTorsion\tMoment-y\tMoment-z\n36\t1.2D+1.6L\tI[12]\t0.0\t0.0\t22.4\t0.0\t-38.6\t0.0`}
                  className="w-full rounded-md bg-[#111827] border border-slate-700/90 px-3 py-2 text-[11px] font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label htmlFor="midas-force-unit" className="text-[11px] text-slate-400 whitespace-nowrap">
                      報表預設單位（標題有標示時將自動辨識）
                    </label>
                    <select
                      id="midas-force-unit"
                      value={midasForceUnit}
                      onChange={(e) => setMidasForceUnit(e.target.value as EtabsUnitSystem)}
                      className="bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-400"
                    >
                      {(Object.keys(ETABS_UNIT_SYSTEMS) as EtabsUnitSystem[]).map((key) => (
                        <option key={key} value={key}>
                          {ETABS_UNIT_SYSTEMS[key].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyPastedMidasForce}
                    disabled={!pastedForceText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>套用貼上之梁柱內力</span>
                  </button>
                </div>
              </div>

              {/* Method 2: Midas Gen Open API (REST POST /post/TABLE BEAMFORCE) */}
              <div className="rounded-lg bg-[#090d16] border border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-100">
                      方式 B：Midas Gen Open API (MAPI-Key) 自動擷取 BEAMFORCE
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      適用於 Midas Gen / Gen NX（於 Midas 右上角 API Settings 取得 MAPI-Key）；若瀏覽器阻擋 CORS，可直接下載本機 Python 腳本一鍵輸出 CSV。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadMidasApiScript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>下載 midas_force_extractor.py</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">Midas API Endpoint</label>
                    <input
                      type="url"
                      value={midasApiUrl}
                      onChange={(e) => setMidasApiUrl(e.target.value)}
                      className="w-full bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">MAPI-Key</label>
                    <input
                      type="password"
                      value={midasApiKey}
                      onChange={(e) => setMidasApiKey(e.target.value)}
                      placeholder="貼上 Midas Gen MAPI-Key"
                      className="w-full bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="text"
                    value={midasApiCases}
                    onChange={(e) => setMidasApiCases(e.target.value)}
                    placeholder="選填：指定載重組合（逗號分隔，如 gLCB1(max), gLCB2(max)；留空擷取全部）"
                    className="flex-1 min-w-[220px] bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={handleFetchMidasApiForces}
                    disabled={fetchingMidasApi || !midasApiKey.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                  >
                    {fetchingMidasApi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>從 Midas API 擷取內力</span>
                  </button>
                </div>

                {/* Copyable Python CLI Command */}
                <div className="flex items-center justify-between gap-2 rounded-md bg-[#111827] border border-slate-800 px-3 py-2 font-mono text-[11px] text-slate-300">
                  <code className="truncate">{midasCliCmd}</code>
                  <button
                    type="button"
                    onClick={handleCopyMidasCliCommand}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-sky-300 shrink-0"
                  >
                    {copiedMidasCmd ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400 font-sans">已複製</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span className="font-sans">複製指令</span>
                      </>
                    )}
                  </button>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowMidasScriptPreview((v) => !v)}
                    className="text-[11px] text-sky-400 hover:text-sky-300"
                  >
                    {showMidasScriptPreview ? '隱藏 Python 擷取腳本預覽' : '檢視 midas_force_extractor.py 程式碼'}
                  </button>
                  {showMidasScriptPreview && (
                    <pre className="mt-2 max-h-44 overflow-auto rounded-md bg-[#0b101b] border border-slate-800 p-3 text-[11px] font-mono text-slate-300 leading-relaxed">
                      {MIDAS_API_PYTHON_SCRIPT}
                    </pre>
                  )}
                </div>
              </div>

              {midasForceError && (
                <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 leading-relaxed">
                  {midasForceError}
                </div>
              )}
            </div>
          )}

          {activeTab === 'import' && (
            <div className="space-y-4">
              {!stagedAccdb && !stagedMidas ? (
                <>
                  {/* Dropzone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`rounded-lg border-2 border-dashed p-7 text-center transition-colors ${
                      isDragging
                        ? 'border-sky-400 bg-sky-500/10'
                        : 'border-slate-700 bg-[#090d16] hover:border-slate-600'
                    }`}
                  >
                    {inspectingAccdb ? (
                      <div className="py-4 space-y-2.5">
                        <Loader2 className="w-7 h-7 text-sky-400 mx-auto animate-spin" />
                        <p className="text-sm font-medium text-slate-200">
                          正在掃描結構模型資料表與配筋設計 (ModelDB / DesignDB)...
                        </p>
                        <p className="text-xs text-slate-400">
                          完全於本機瀏覽器記憶體解析，不會上傳模型檔案
                        </p>
                      </div>
                    ) : (
                      <>
                        <FileUp className="w-7 h-7 text-sky-400 mx-auto mb-3" />
                        <p className="text-sm font-medium text-slate-200">
                          拖放 Midas Gen <span className="font-mono text-sky-300">.mgn / .mgt</span> 或 ETABS{' '}
                          <span className="font-mono text-sky-300">.accdb / .mdb</span> 檔案至此處
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          支援 Midas .mgn XML（ModelDB + DesignDB 配筋）、Beam Force Excel (.xlsx/.xls) / CSV 梁柱內力表疊加
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-4 py-2 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
                          >
                            選擇 .mgn / .xlsx / .accdb 檔案
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('midasForce')}
                            className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-800 text-sky-300 hover:bg-slate-700 transition-colors"
                          >
                            取得 / 貼上 Midas 梁柱內力
                          </button>
                          {currentModel && (
                            <button
                              type="button"
                              onClick={handleExportCurrentModelJson}
                              className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors"
                            >
                              匯出目前模型 JSON
                            </button>
                          )}
                        </div>
                      </>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".mgn,.mgt,.mct,.mgb,.accdb,.mdb,.xlsx,.xls,.csv,.txt,.json"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </div>

                  {/* Dual Software Export Guide (Midas Gen + ETABS) */}
                  <div className="rounded-lg bg-[#090d16] border border-slate-800 p-4 space-y-3">
                    <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <Table2 className="w-3.5 h-3.5 text-sky-400" />
                      <span>Midas Gen / ETABS 匯出格式指引</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                      <div className="rounded bg-[#111827] border border-slate-800/90 p-2.5 space-y-1.5">
                        <div className="font-semibold text-sky-300">Midas Gen (.mgn + 梁柱內力)</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          File → Export → midas Drawing (.mgn)
                        </div>
                        <div className="text-slate-400 leading-relaxed">
                          自動解析 <span className="font-mono text-slate-300">ModelDB</span> 與{' '}
                          <span className="font-mono text-slate-300">DesignDB</span> 配筋；梁柱內力請由{' '}
                          <span className="font-mono text-slate-300">Result Tables → Beam → Force</span>{' '}
                          匯出 <span className="font-mono text-slate-300">.xlsx / .csv</span> 或直接複製貼上（或透過 Open API 擷取）。
                        </div>
                      </div>
                      <div className="rounded bg-[#111827] border border-slate-800/90 p-2.5 space-y-1.5">
                        <div className="font-semibold text-sky-300">ETABS 18–23 (.accdb / .mdb)</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          File → Export → ETABS Tables to Access
                        </div>
                        <div className="text-slate-400 leading-relaxed">
                          勾選 <span className="font-mono text-slate-300">Program Control</span>、
                          <span className="font-mono text-slate-300">Story Definitions</span>、
                          <span className="font-mono text-slate-300">Connectivity</span> 及{' '}
                          <span className="font-mono text-slate-300">Element Forces / Story Drifts</span>。
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              ) : stagedMidas ? (
                /* Staged Midas Gen (.mgn XML / .mgt) Inspection & Confirmation Panel */
                <div className="space-y-4">
                  <div className="rounded-lg bg-[#090d16] border border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate font-mono">
                        {stagedMidas.inspection.fileName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                        {formatFileSize(stagedMidas.inspection.fileSizeBytes)} ·{' '}
                        {stagedMidas.inspection.fileFormat === 'mgn-xml' ? 'MGN XML (DBPool)' : 'MGT 文字檔'} ·{' '}
                        {stagedMidas.inspection.encoding.toUpperCase()}
                        {stagedMidas.inspection.designCode ? ` · ${stagedMidas.inspection.designCode}` : ''}
                      </div>
                      {stagedMidas.inspection.materialSummary && (
                        <div className="text-[11px] font-mono text-sky-300/90 mt-0.5">
                          材料：{stagedMidas.inspection.materialSummary}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={clearStagedImport}
                      disabled={parsingAccdb}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>重新選擇檔案</span>
                    </button>
                  </div>

                  {/* MGN / MGT Summary Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 px-3 py-2.5">
                      <div className="text-[11px] text-slate-400">節點 / 元素</div>
                      <div className="text-sm font-mono tabular-nums font-semibold text-slate-100 mt-0.5">
                        {stagedMidas.inspection.nodeCount} / {stagedMidas.inspection.elementCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 px-3 py-2.5">
                      <div className="text-[11px] text-slate-400">梁 / 柱構件</div>
                      <div className="text-sm font-mono tabular-nums font-semibold text-sky-300 mt-0.5">
                        {stagedMidas.inspection.beamMemberCount} / {stagedMidas.inspection.columnMemberCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 px-3 py-2.5">
                      <div className="text-[11px] text-slate-400">RC 梁 / 柱配筋</div>
                      <div className="text-sm font-mono tabular-nums font-semibold text-emerald-400 mt-0.5">
                        {stagedMidas.inspection.beamRebarDesignCount} /{' '}
                        {stagedMidas.inspection.columnRebarDesignCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 px-3 py-2.5">
                      <div className="text-[11px] text-slate-400">樓層 / 斷面</div>
                      <div className="text-sm font-mono tabular-nums font-semibold text-slate-100 mt-0.5">
                        {stagedMidas.inspection.storyCount || '自動'} / {stagedMidas.inspection.sectionCount}
                      </div>
                    </div>
                  </div>

                  {/* DesignDB Rebar Confirmation Banner + Sorted by Property / Sorted by Member Selector */}
                  {stagedMidas.inspection.beamRebarDesignCount +
                    stagedMidas.inspection.columnRebarDesignCount +
                    (stagedMidas.inspection.beamSectRebarDesignCount || 0) +
                    (stagedMidas.inspection.columnSectRebarDesignCount || 0) >
                    0 && (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 px-3.5 py-3 text-xs space-y-2.5">
                      <div className="text-emerald-300">
                        已解析 DesignDB 雙模式完整配筋（匯入後亦可隨時於配筋頁一鍵切換）：
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedMidasSortMode('property')}
                          disabled={
                            (stagedMidas.inspection.beamSectRebarDesignCount || 0) +
                              (stagedMidas.inspection.columnSectRebarDesignCount || 0) ===
                            0
                          }
                          className={`text-left rounded-md px-3 py-2 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            selectedMidasSortMode === 'property'
                              ? 'bg-sky-500/20 border-sky-400/70 text-sky-100'
                              : 'bg-[#090d16]/80 border-slate-700/80 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <div className="font-semibold text-xs flex items-center justify-between gap-2">
                            <span>Sorted by Property (依斷面屬性)</span>
                            {selectedMidasSortMode === 'property' && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/30 text-sky-200">
                                已選
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {stagedMidas.inspection.beamSectRebarDesignCount ?? 0} 梁斷面 /{' '}
                            {stagedMidas.inspection.columnSectRebarDesignCount ?? 0} 柱斷面（同斷面統一配筋，與 DShop 一致）
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedMidasSortMode('member')}
                          disabled={
                            stagedMidas.inspection.beamRebarDesignCount +
                              stagedMidas.inspection.columnRebarDesignCount ===
                            0
                          }
                          className={`text-left rounded-md px-3 py-2 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            selectedMidasSortMode === 'member'
                              ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-100'
                              : 'bg-[#090d16]/80 border-slate-700/80 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <div className="font-semibold text-xs flex items-center justify-between gap-2">
                            <span>Sorted by Member (依單支構件)</span>
                            {selectedMidasSortMode === 'member' && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-200">
                                已選
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {stagedMidas.inspection.beamRebarDesignCount} 梁構件 /{' '}
                            {stagedMidas.inspection.columnRebarDesignCount} 柱構件（保留各構件獨立配筋）
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Collapsible ModelDB / DesignDB Table Diagnostics */}
                  {stagedMidas.inspection.tables.length > 0 && (
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 overflow-hidden">
                      <div className="px-3.5 py-2 border-b border-slate-800 text-[11px] font-semibold text-slate-300 flex items-center justify-between gap-2">
                        <span>
                          已辨識資料表 ({stagedMidas.inspection.tables.filter((t) => t.recordCount > 0).length} 張有資料)
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setShowSchemaDiag((v) => !v)}
                            className="font-normal text-sky-400 hover:text-sky-300"
                          >
                            {showSchemaDiag ? '隱藏資料表診斷' : '檢視資料表診斷'}
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyMidasDiagnostics}
                            className="font-normal text-slate-400 hover:text-slate-200"
                          >
                            {copiedDiag ? '已複製診斷' : '複製診斷'}
                          </button>
                        </div>
                      </div>
                      {showSchemaDiag && (
                        <div className="max-h-40 overflow-y-auto divide-y divide-slate-800/70">
                          {stagedMidas.inspection.tables
                            .filter((t) => t.recordCount > 0)
                            .map((t) => (
                              <div
                                key={`${t.database}-${t.tableName}`}
                                className="px-3.5 py-1.5 flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                    {t.database}
                                  </span>
                                  <span className="font-mono text-slate-200 truncate">
                                    {t.tableName}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                                  {t.recordCount.toLocaleString()}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Optional Beam Force / Story Drift Excel / CSV Attachment */}
                  <div className="rounded-lg bg-[#090d16] border border-slate-800 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-200">
                          選用：同時附加 Midas 梁柱內力表（Beam Force Excel .xlsx / .xls / CSV / TXT）
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          .mgn 檔含幾何與 RC 配筋（不含原始工況內力）；附加{' '}
                          <span className="font-mono text-slate-300">Result Tables → Beam → Force</span>{' '}
                          匯出之 Excel 或 CSV 後即可一次載入所有梁、柱內力（也可載入後直接 Ctrl+V 貼上或 API 擷取）。
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => midasOverlayInputRef.current?.click()}
                        className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-sky-300 hover:bg-slate-700 whitespace-nowrap shrink-0"
                      >
                        {stagedMidas.overlayResult ? '更換內力報表' : '附加 Excel / CSV'}
                      </button>
                      <input
                        ref={midasOverlayInputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv,.txt"
                        onChange={handleAttachMidasOverlay}
                        className="hidden"
                      />
                    </div>
                    {stagedMidas.overlayResult && (
                      <div className="rounded bg-emerald-500/10 border border-emerald-500/40 px-3 py-1.5 text-[11px] text-emerald-300 flex items-center justify-between gap-2">
                        <span className="truncate font-mono">
                          已附加：{stagedMidas.overlayResult.fileName}（{stagedMidas.overlayResult.kindLabel}）
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setStagedMidas({ ...stagedMidas, overlayResult: undefined })
                          }
                          className="text-emerald-200 hover:text-white shrink-0"
                        >
                          移除
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Unit selector when MGT or CSV overlay attached */}
                  {(stagedMidas.inspection.fileFormat === 'mgt-text' || stagedMidas.overlayResult) && (
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 p-3.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="mgt-unit-select" className="text-xs font-semibold text-slate-200">
                          Midas 內力報表 / MGT 單位系統（換算為內部 kN, m）
                        </label>
                        <select
                          id="mgt-unit-select"
                          value={selectedUnit}
                          onChange={(e) => setSelectedUnit(e.target.value as EtabsUnitSystem)}
                          className="bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-400"
                        >
                          {(Object.keys(ETABS_UNIT_SYSTEMS) as EtabsUnitSystem[]).map((key) => (
                            <option key={key} value={key}>
                              {ETABS_UNIT_SYSTEMS[key].label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {stagedMidas.inspection.detectedUnitNote}
                      </p>
                    </div>
                  )}

                  {/* Confirm Import Actions */}
                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={clearStagedImport}
                      disabled={parsingAccdb}
                      className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImportMidas}
                      disabled={parsingAccdb || stagedMidas.inspection.elementCount === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors"
                    >
                      {parsingAccdb && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {parsingAccdb ? '正在建立 Midas 模型...' : '確認匯入 Midas Gen 模型與配筋'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : stagedAccdb ? (
                /* Staged ACCDB Inspection & Import Confirmation Panel */
                <div className="space-y-4">
                  {/* File Summary Header */}
                  <div className="rounded-lg bg-[#090d16] border border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate font-mono">
                        {stagedAccdb.inspection.fileName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                        {formatFileSize(stagedAccdb.inspection.fileSizeBytes)}
                        {stagedAccdb.inspection.etabsVersionHint
                          ? ` · ${stagedAccdb.inspection.etabsVersionHint}`
                          : ''}{' '}
                        · 共 {stagedAccdb.inspection.allTableNames.length} 張資料表 · 已辨識{' '}
                        {stagedAccdb.inspection.detectedTables.length} 張 ETABS 關鍵表
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearStagedImport}
                      disabled={parsingAccdb}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>重新選擇檔案</span>
                    </button>
                  </div>

                  {/* Detected Tables List + Collapsible Column Diagnostics */}
                  {stagedAccdb.inspection.detectedTables.length > 0 ? (
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 overflow-hidden">
                      <div className="px-3.5 py-2 border-b border-slate-800 text-[11px] font-semibold text-slate-300 flex items-center justify-between gap-2">
                        <span>已偵測之 ETABS 資料表</span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setShowSchemaDiag((v) => !v)}
                            className="font-normal text-sky-400 hover:text-sky-300"
                          >
                            {showSchemaDiag ? '隱藏欄位診斷' : '檢視欄位診斷'}
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyAccdbDiagnostics}
                            className="font-normal text-slate-400 hover:text-slate-200"
                          >
                            {copiedDiag ? '已複製診斷' : '複製診斷'}
                          </button>
                        </div>
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/70">
                        {stagedAccdb.inspection.detectedTables.map((hit) => (
                          <div
                            key={`${hit.role}-${hit.tableName}`}
                            className="px-3.5 py-1.5 space-y-1 text-xs"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0 flex items-center gap-2">
                                <span className="text-slate-300 shrink-0">{hit.role}</span>
                                <span className="font-mono text-[11px] text-slate-500 truncate">
                                  {hit.tableName}
                                </span>
                              </div>
                              <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                                {hit.rowCount.toLocaleString()}
                              </span>
                            </div>
                            {showSchemaDiag && hit.columns.length > 0 && (
                              <div className="font-mono text-[10px] text-slate-500 break-words leading-relaxed">
                                欄位：{hit.columns.join(', ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2 text-xs text-amber-200">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>未偵測到標準 ETABS 英文資料表名稱</span>
                      </div>
                      <p className="text-[11px] text-amber-200/80">
                        請確認 ETABS 匯出時已勾選 Element Forces、Story Drifts 或 Connectivity 相關表格。此檔案內含表格：
                      </p>
                      <div className="font-mono text-[11px] text-amber-100/90 bg-[#090d16]/70 rounded p-2 max-h-24 overflow-y-auto">
                        {stagedAccdb.inspection.allTableNames.slice(0, 20).join(', ') || '（無使用者資料表）'}
                      </div>
                    </div>
                  )}

                  {/* Geometry Mode Notice */}
                  {!stagedAccdb.inspection.hasExactGeometry &&
                    stagedAccdb.inspection.detectedTables.length > 0 && (
                      <div className="rounded-md border border-slate-700 bg-[#090d16] px-3.5 py-2.5 text-[11px] text-slate-300 leading-relaxed">
                        未包含節點/桿件幾何座標表，匯入後將依樓層與桿件編號自動建構等效 3D 框架，並完整載入原始內力供 CAD 配筋設計使用。
                      </div>
                    )}

                  {/* ETABS ACI Concrete Design & Material Auto-Detection Banner */}
                  {(stagedAccdb.inspection.hasConcreteDesign ||
                    stagedAccdb.inspection.materialSummaryHint) && (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 px-3.5 py-2.5 text-[11px] text-emerald-200 space-y-1">
                      <div className="font-semibold text-emerald-300">
                        已偵測 ETABS 混凝土材料與設計結果
                        {stagedAccdb.inspection.designCodeHint
                          ? ` (${stagedAccdb.inspection.designCodeHint})`
                          : ''}
                      </div>
                      <div className="font-mono text-emerald-100/90">
                        {[
                          stagedAccdb.inspection.materialSummaryHint
                            ? `自動套用材料：${stagedAccdb.inspection.materialSummaryHint}`
                            : '',
                          stagedAccdb.inspection.hasConcreteDesign
                            ? '匯入後將一併帶入 ETABS 梁/柱 ACI 設計鋼筋量與接頭檢核'
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  )}

                  {/* Unit System Selector */}
                  <div className="rounded-lg bg-[#090d16] border border-slate-800 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="accdb-unit-select" className="text-xs font-semibold text-slate-200">
                        ETABS 匯出單位系統（換算為內部 kN, m）
                      </label>
                      <select
                        id="accdb-unit-select"
                        value={selectedUnit}
                        onChange={(e) => setSelectedUnit(e.target.value as EtabsUnitSystem)}
                        className="bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-400"
                      >
                        {(Object.keys(ETABS_UNIT_SYSTEMS) as EtabsUnitSystem[]).map((key) => (
                          <option key={key} value={key}>
                            {ETABS_UNIT_SYSTEMS[key].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {stagedAccdb.inspection.detectedUnitNote}
                    </p>
                  </div>

                  {/* Load Cases / Combos Multi-select */}
                  {stagedAccdb.inspection.availableCases.length > 0 && (
                    <div className="rounded-lg bg-[#090d16] border border-slate-800 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-200">
                          載重組合 / 工況篩選{' '}
                          <span className="font-mono tabular-nums text-sky-300 font-normal">
                            ({selectedCases.length} / {stagedAccdb.inspection.availableCases.length})
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCases(stagedAccdb.inspection.recommendedCases)
                            }
                            className="text-sky-300 hover:text-sky-200"
                          >
                            建議全選 ({stagedAccdb.inspection.recommendedCases.length})
                          </button>
                          <span className="text-slate-700">|</span>
                          <button
                            type="button"
                            onClick={() => {
                              const combos = stagedAccdb.inspection.availableCases.filter((c) => {
                                const u = c.toUpperCase();
                                return (
                                  u.includes('COMB') ||
                                  u.includes('DCON') ||
                                  u.includes('UDCON') ||
                                  u.includes('ENV') ||
                                  u.includes('+')
                                );
                              });
                              setSelectedCases(
                                combos.length > 0 ? combos : stagedAccdb.inspection.recommendedCases
                              );
                            }}
                            className="text-slate-300 hover:text-sky-300"
                          >
                            僅設計組合
                          </button>
                          <span className="text-slate-700">|</span>
                          <button
                            type="button"
                            onClick={() => setSelectedCases(stagedAccdb.inspection.availableCases)}
                            className="text-slate-300 hover:text-sky-300"
                          >
                            全部
                          </button>
                          <span className="text-slate-700">|</span>
                          <button
                            type="button"
                            onClick={() => setSelectedCases([])}
                            className="text-slate-400 hover:text-slate-200"
                          >
                            清除
                          </button>
                        </div>
                      </div>

                      <div className="max-h-36 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {stagedAccdb.inspection.availableCases.map((caseName) => {
                          const active = selectedCases.includes(caseName);
                          return (
                            <button
                              key={caseName}
                              type="button"
                              onClick={() => toggleLoadCase(caseName)}
                              className={`px-2.5 py-1.5 rounded text-left text-[11px] font-mono truncate border transition-colors ${
                                active
                                  ? 'bg-sky-500/15 border-sky-500/60 text-sky-200'
                                  : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                              title={caseName}
                            >
                              {caseName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Confirm Import Actions */}
                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={clearStagedImport}
                      disabled={parsingAccdb}
                      className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImportAccdb}
                      disabled={
                        parsingAccdb || stagedAccdb.inspection.detectedTables.length === 0
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors"
                    >
                      {parsingAccdb && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {parsingAccdb ? '正在建立結構模型...' : '確認匯入 ACCDB 分析結果'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : null}

              {importError && (
                <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                  {importError}
                </div>
              )}
            </div>
          )}

          {activeTab === 'models' && (
            <div className="space-y-5">
              {/* Local Browser Snapshots */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-200">
                    瀏覽器本機暫存快照 (LocalStorage)
                  </h3>
                  <button
                    type="button"
                    disabled={!currentModel}
                    onClick={handleSaveSnapshot}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-sky-300 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>儲存目前模型快照</span>
                  </button>
                </div>

                {snapshots.length === 0 ? (
                  <div className="rounded-lg border border-slate-800 bg-[#090d16] p-4 text-xs text-slate-400 text-center">
                    尚未儲存本機快照。點擊右上角「儲存目前模型快照」可快速保留當前分析結果於瀏覽器本機。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="rounded-lg border border-slate-800 bg-[#090d16] px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-200 truncate">
                            {snap.name}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            {snap.savedAt} · {snap.storyCount} 層 · {snap.frameCount} 桿件
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onLoadModel(snap.model, `已載入本機快照「${snap.name}」`);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>載入</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSnapshot(snap.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800"
                            aria-label="刪除快照"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
