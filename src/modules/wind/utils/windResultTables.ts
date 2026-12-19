import type {
  GeneralWindResult,
  LowRiseWindResult,
  WindCalculationResult,
  WindDirectionKey,
  WindTableColumn,
  WindTableModel,
} from '../types/wind';

const PARAMETER_META: Record<string, [string, string, string, string]> = {
  v10c: ['基本設計風速', 'V₁₀(C)', 'm/s', '2.4節'],
  I: ['用途係數', 'I', '—', '表2.1'],
  terrain: ['地況種類', 'terrain', '—', '2.3節'],
  h: ['建築物高度', 'h', 'm', '幾何'],
  B: ['迎風面寬度', 'B', 'm', '幾何'],
  L: ['建築深度', 'L', 'm', '幾何'],
  enclosure: ['封閉型式', 'enclosure', '—', '表2.17'],
  roof_type: ['屋頂型式', 'roof', '—', '表2.5／2.24'],
  theta: ['屋頂坡度', 'θ', 'deg', '幾何'],
  fn: ['X向順風自然頻率', 'fₙ,X', 'Hz', '動力參數'],
  fa: ['X向橫風自然頻率', 'fₐ,X', 'Hz', '動力參數'],
  ft: ['X向扭轉自然頻率', 'fₜ,X', 'Hz', '動力參數'],
  fn_orth: ['Y向順風自然頻率', 'fₙ,Y', 'Hz', '動力參數'],
  fa_orth: ['Y向橫風自然頻率', 'fₐ,Y', 'Hz', '動力參數'],
  ft_orth: ['Y向扭轉自然頻率', 'fₜ,Y', 'Hz', '動力參數'],
  beta: ['阻尼比', 'β', '—', '動力參數'],
  n_levels: ['沿高度分層數', 'n', '層', '離散'],
  story_heights: ['各層自訂樓高（由下往上）', 'hᵢ', 'm', '樓層幾何'],
  parapet_height: ['女兒牆高度', 'hₚ−h', 'm', '幾何'],
  topo_feature: ['特殊地形型式', 'feature', '—', '2.6節'],
  topo_H: ['特殊地形高度', 'H', 'm', '式2.8'],
  topo_Lh: ['上風坡水平尺度', 'Lₕ', 'm', '式2.8'],
  topo_x: ['距地形頂端距離', 'x', 'm', '式2.8'],
  topo_site_qualified: ['特殊地形適用條件確認', 'qualified', '—', '2.6節'],
  internal_volume: ['內部體積', 'Vᵢ', 'm³', '式2.20'],
  total_opening_area: ['總開口面積', 'A₀g', 'm²', '式2.20'],
  positive_opening_height: ['正內壓最高開口高度', 'zₕ₀', 'm', '式2.2'],
  open_Cf: ['開放式風力係數', 'C_f', '—', '表2.9～2.16'],
  open_Ac: ['開放式特徵面積', 'A_c', 'm²', '式2.4'],
  open_zAc: ['開放式面積形心高度', 'z_Ac', 'm', '式2.4'],
  calculation_mode: ['牆面計算模式', 'mode', '—', '式2.1／2.2'],
  regular_rectangular: ['規則矩形平面', 'regular', '—', '適用性'],
  rigid_diaphragm: ['剛性樓版', 'rigid', '—', '適用性'],
  opposing_areas_similar: ['相對牆面面積相近', 'similar', '—', '適用性'],
  surfaces: ['自訂表面數量', 'surfaces', '個', '逐表面法'],
};

const SUMMARY_META: Array<[string, string, string, string, string, string]> = [
  ['fn', '動力計算', 'X向順風自然頻率', 'fₙ,X', 'Hz', '動力參數'],
  ['fa', '動力計算', 'X向橫風自然頻率', 'fₐ,X', 'Hz', '動力參數'],
  ['ft', '動力計算', 'X向扭轉自然頻率', 'fₜ,X', 'Hz', '動力參數'],
  ['fn_orth', '動力計算', 'Y向順風自然頻率', 'fₙ,Y', 'Hz', '動力參數'],
  ['fa_orth', '動力計算', 'Y向橫風自然頻率', 'fₐ,Y', 'Hz', '動力參數'],
  ['ft_orth', '動力計算', 'Y向扭轉自然頻率', 'fₜ,Y', 'Hz', '動力參數'],
  ['GCpi_base', '內風壓', '基本內風壓係數', 'GCpi,base', '—', '表2.17'],
  ['Ri', '內風壓', '內風壓折減係數', 'Rᵢ', '—', '式2.20'],
  ['GCpi', '內風壓', '採用內風壓係數', 'GCpi', '—', '表2.17'],
  ['Kzt_h', '風速壓', '建築頂部地形係數', 'Kzt(h)', '—', '式2.8'],
  ['q_h', '風速壓', '建築頂部風速壓', 'q(h)', 'kgf/m²', '式2.6'],
  ['cp_windward', '外風壓', 'X向迎風面風壓係數', 'Cp,w,X', '—', '表2.4'],
  ['cp_leeward', '外風壓', 'X向背風面風壓係數', 'Cp,l,X', '—', '表2.4'],
  ['base_shear_D', '設計結果', 'X向順風底部剪力', 'V_D,X', 'kgf', 'ΣW_Dz'],
  ['base_shear_D_mean', '設計結果', 'X向平均風底部剪力', 'V̄_D,X', 'kgf', 'ΣW̄_Dz'],
  ['overturning_moment_D', '設計結果', 'X向傾倒彎矩', 'M_D,X', 'kgf-m', 'ΣW_Dz·z'],
  ['lambda', '低矮建築', '高度／地況調整係數', 'λ', '—', '表2.23'],
  ['IV2', '低矮建築', '用途係數與風速平方', '[I·V₁₀(C)]²', '(m/s)²', '式2.25'],
  ['applicable', '適用性', '規範適用檢核', 'applicable', '—', '第2章'],
];

const NESTED_RESULT_UNITS: Record<string, string> = {
  zbar: 'm',
  Lz: 'm',
  Vz: 'm/s',
  Vh: 'm/s',
  fa: 'Hz',
  ft: 'Hz',
  q_i: 'kgf/m²',
  q_p: 'kgf/m²',
  p_windward: 'kgf/m²',
  p_leeward: 'kgf/m²',
  A_p: 'm²',
  h_p: 'm',
  F: 'kgf',
  force_vertical: 'kgf',
  S_pL: 'kgf',
  base_shear_L: 'kgf',
  base_torsion: 'kgf-m',
};

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'number') {
    if (Math.abs(value) >= 1000.0) {
      return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return Number(value.toFixed(4)).toString();
  }
  if (Array.isArray(value)) return String(value.length);
  return String(value);
}

function fmtNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function buildSummaryTable(result: WindCalculationResult): WindTableModel {
  const rows: string[][] = [];
  const inp = result.input as unknown as Record<string, unknown>;
  for (const [key, rawVal] of Object.entries(inp)) {
    if (key === 'location') continue;
    const [label, symbol, unit, basis] = PARAMETER_META[key] ?? [key, key, '—', '輸入'];
    let val: unknown = rawVal;
    if (key === 'surfaces' && Array.isArray(rawVal)) {
      val = rawVal.length;
    } else if (key === 'story_heights') {
      val =
        rawVal === null
          ? '均分'
          : Array.isArray(rawVal)
            ? rawVal.map((h) => displayValue(h)).join('、')
            : displayValue(rawVal);
    }
    rows.push(['輸入參數', label, symbol, displayValue(val), unit, basis]);
  }

  const resObj = result as unknown as Record<string, unknown>;
  for (const [key, group, label, symbol, unit, basis] of SUMMARY_META) {
    if (key in resObj && resObj[key] !== undefined) {
      rows.push([group, label, symbol, displayValue(resObj[key]), unit, basis]);
    }
  }

  if (result.method === 'general') {
    const grX = result.gust_rigid;
    const grY = result.gust_rigid_orth;
    const gfX = result.gust_flexible;
    const gfY = result.gust_flexible_orth;
    const xUsesGf = !result.open_structure && result.is_flexible;
    const yUsesGf = !result.open_structure && result.is_flexible_orth;

    rows.push(
      [
        '陣風反應',
        'X向設計採用陣風反應因子',
        xUsesGf ? 'Gf,X' : 'G_X',
        displayValue(result.G),
        '—',
        xUsesGf ? '式2.13（柔性）' : result.open_structure ? '式2.9（表2.1開放式）' : '式2.9（普通）',
      ],
      [
        '陣風反應',
        'Y向設計採用陣風反應因子',
        yUsesGf ? 'Gf,Y' : 'G_Y',
        displayValue(result.G_orth),
        '—',
        yUsesGf ? '式2.13（柔性）' : result.open_structure ? '式2.9（表2.1開放式）' : '式2.9（普通）',
      ],
      ['陣風反應', 'X向普通建築物陣風反應因子', 'G_X', displayValue(grX.G), '—', '式2.9'],
      ['陣風反應', 'X向柔性建築物陣風反應因子', 'Gf,X', displayValue(gfX.Gf), '—', '式2.13'],
      ['陣風反應', 'Y向普通建築物陣風反應因子', 'G_Y', displayValue(grY.G), '—', '式2.9'],
      ['陣風反應', 'Y向柔性建築物陣風反應因子', 'Gf,Y', displayValue(gfY.Gf), '—', '式2.13'],
      ['陣風反應', '等效結構高度', 'z̄', displayValue(grX.zbar), 'm', '2.7節'],
      ['陣風反應', '等效高度處紊流強度', 'Iz̄', displayValue(grX.Iz), '—', '式2.10'],
      ['陣風反應', '紊流積分尺度', 'L̄z', displayValue(grX.Lz), 'm', '式2.12'],
      ['陣風反應', 'X向背景反應因子', 'Q_X', displayValue(grX.Q), '—', '式2.11'],
      ['陣風反應', 'Y向背景反應因子', 'Q_Y', displayValue(grY.Q), '—', '式2.11'],
      ['陣風反應', '等效高度每小時平均風速', 'V̄z̄', displayValue(gfX.Vz), 'm/s', '式2.19'],
      ['陣風反應', 'X向共振反應尖峰因子', 'gR,X', displayValue(gfX.gR), '—', '式2.14'],
      ['陣風反應', 'X向無因次頻率 / 頻譜係數 Rn', 'N1 / Rn (X)', `${displayValue(gfX.N1)} / ${displayValue(gfX.Rn)}`, '—', '式2.16／2.17'],
      ['陣風反應', 'X向氣動力導納 Rh / RB / RL', 'Rh/RB/RL (X)', `${displayValue(gfX.Rh)} / ${displayValue(gfX.RB)} / ${displayValue(gfX.RL)}`, '—', '式2.18'],
      ['陣風反應', 'X向共振反應因子', 'R_X', displayValue(gfX.R), '—', '式2.15'],
      ['陣風反應', 'Y向共振反應尖峰因子', 'gR,Y', displayValue(gfY.gR), '—', '式2.14'],
      ['陣風反應', 'Y向無因次頻率 / 頻譜係數 Rn', 'N1 / Rn (Y)', `${displayValue(gfY.N1)} / ${displayValue(gfY.Rn)}`, '—', '式2.16／2.17'],
      ['陣風反應', 'Y向氣動力導納 Rh / RB / RL', 'Rh/RB/RL (Y)', `${displayValue(gfY.Rh)} / ${displayValue(gfY.RB)} / ${displayValue(gfY.RL)}`, '—', '式2.18'],
      ['陣風反應', 'Y向共振反應因子', 'R_Y', displayValue(gfY.R), '—', '式2.15']
    );

    if (result.directions?.primary && result.directions?.orthogonal) {
      const pDir = result.directions.primary;
      const oDir = result.directions.orthogonal;
      if (pDir.width > 0) {
        rows.push(['外風壓', 'X向深寬比', 'L/B (X)', displayValue(pDir.depth / pDir.width), '—', '表2.4']);
      }
      if (oDir.width > 0) {
        rows.push(['外風壓', 'Y向深寬比', 'L/B (Y)', displayValue(oDir.depth / oDir.width), '—', '表2.4']);
      }
      if (oDir.cp_windward !== undefined) {
        rows.push(['外風壓', 'Y向迎風面風壓係數', 'Cp,w,Y', displayValue(oDir.cp_windward), '—', '表2.4']);
      }
      if (oDir.cp_leeward !== undefined) {
        rows.push(['外風壓', 'Y向背風面風壓係數', 'Cp,l,Y', displayValue(oDir.cp_leeward), '—', '表2.4']);
      }
    }

    for (const caseName of ['positive', 'negative'] as const) {
      const c = result.internal_pressure_cases[caseName];
      const caseLabel = caseName === 'positive' ? '正內壓案例' : '負內壓案例';
      rows.push(['內風壓', `${caseLabel}係數`, 'GCpi', displayValue(c.GCpi), '—', '表2.17']);
      rows.push(['內風壓', `${caseLabel}速度壓`, 'q_i', displayValue(c.q_i), 'kgf/m²', '式2.1／2.2']);
      rows.push(['內風壓', `${caseLabel}內風壓`, 'q_i(GCpi)', displayValue(c.q_i * c.GCpi), 'kgf/m²', '式2.1／2.2']);
    }
  }

  const nestedSections: Array<[string, string]> = [
    ['topo', '特殊地形'],
    ['open_force', '開放式設計'],
    ['roof', '屋頂設計'],
    ['parapet', '女兒牆'],
    ['crosswind', '橫風向'],
    ['torsion', '扭轉向'],
  ];
  const skipNested = new Set(['levels', 'cases', 'level_torsion', 'BS_D_candidates', 'BW_D_candidates']);
  for (const [resKey, group] of nestedSections) {
    const section = resObj[resKey];
    if (!section || typeof section !== 'object') continue;
    for (const [k, v] of Object.entries(section as Record<string, unknown>)) {
      if (skipNested.has(k) || (typeof v === 'object' && v !== null)) continue;
      rows.push([group, k, k, displayValue(v), NESTED_RESULT_UNITS[k] ?? '—', resKey]);
    }
  }

  const dirs = resObj.directions as Record<string, Record<string, unknown>> | undefined;
  if (dirs) {
    for (const [dirKey, label] of [
      ['primary', 'X 向來風'],
      ['orthogonal', 'Y 向來風'],
    ] as const) {
      const d = dirs[dirKey];
      if (!d) continue;
      for (const [k, sym, unit] of [
        ['width', 'B', 'm'],
        ['depth', 'L', 'm'],
        ['base_shear_D', 'V_D', 'kgf'],
        ['base_shear_D_mean', 'V̄_D', 'kgf'],
        ['overturning_moment_D', 'M_D', 'kgf-m'],
        ['base_shear_L_static', 'V_L,static', 'kgf'],
        ['vertical_force', 'W_V', 'kgf'],
      ] as const) {
        if (k in d && d[k] !== undefined) {
          rows.push(['方向結果', `${label} ${k}`, sym, displayValue(d[k]), unit, '方向彙整']);
        }
      }
    }
  }

  return {
    id: 'summary',
    title: '參數總表',
    columns: [
      { id: 'group', heading: '分類', align: 'left' },
      { id: 'name', heading: '參數／計算結果', align: 'left' },
      { id: 'symbol', heading: '符號', align: 'center' },
      { id: 'value', heading: '數值', align: 'right' },
      { id: 'unit', heading: '單位', align: 'center' },
      { id: 'basis', heading: '依據／公式', align: 'center' },
    ],
    rows,
    footer: `共列出 ${rows.length} 項輸入與計算參數`,
  };
}

function buildBaseForceTable(result: WindCalculationResult): WindTableModel {
  const rows: string[][] = [];
  const entries: Array<[WindDirectionKey, string]> = [
    ['primary', 'X 向來風'],
    ['orthogonal', 'Y 向來風'],
  ];

  for (const [dirKey, label] of entries) {
    const dir = result.directions?.[dirKey];
    const cw = dirKey === 'primary' ? result.crosswind : result.crosswind_orthogonal;
    const tor = dirKey === 'primary' ? result.torsion : result.torsion_orthogonal;
    rows.push([
      label,
      fmtNum(dir?.base_shear_D, 1),
      fmtNum(cw?.base_shear_L, 1),
      fmtNum(tor?.base_torsion, 1),
    ]);
  }

  return {
    id: 'base-force',
    title: 'X／Y 向基底設計力',
    columns: [
      { id: 'direction', heading: '風來向', align: 'center' },
      { id: 'VD', heading: '順風向基底剪力 (kgf)', align: 'right' },
      { id: 'VL', heading: '橫風向基底剪力 (kgf)', align: 'right' },
      { id: 'MT', heading: '基底扭矩 (kgf-m)', align: 'right' },
    ],
    rows,
    footer: 'X 向＝主來風方向；Y 向＝正交來風方向',
  };
}

function formatWindFloorLabel(index: number, total: number, matchesStoryCount: boolean): string {
  if (!matchesStoryCount) {
    return `層級 ${index + 1}`;
  }
  const slabLabel = index === total - 1 ? 'RF' : `${index + 2}F`;
  return `${slabLabel} (${index + 1}F)`;
}

function buildGeneralLevelTable(
  result: GeneralWindResult,
  directionKey: WindDirectionKey,
  title: string
): WindTableModel {
  const direction = result.directions![directionKey];
  const levels = direction.levels;
  const cw = directionKey === 'primary' ? result.crosswind : result.crosswind_orthogonal;
  const tor = directionKey === 'primary' ? result.torsion : result.torsion_orthogonal;

  const cwByZ = new Map<number, number>();
  for (const lv of cw?.level_forces ?? []) {
    cwByZ.set(Number(lv.z_top.toFixed(4)), lv.W_Lz);
  }
  const torByZ = new Map<number, number>();
  for (const lv of tor?.level_torsion ?? []) {
    torByZ.set(Number(lv.z_top.toFixed(4)), lv.M_Tz ?? lv.S_Tz ?? 0);
  }

  const isSurface = direction.calculation_method === 'surface';
  const matchesStoryCount = levels.length === result.input.n_levels;
  let columns: WindTableColumn[];
  const rows: string[][] = [];

  if (isSurface) {
    columns = [
      { id: 'floor', heading: matchesStoryCount ? '樓層（層頂）' : '作用層級', align: 'center' },
      { id: 'z', heading: '作用高度 z (m)', align: 'right' },
      { id: 'trib_h', heading: '分擔高度 (m)', align: 'right' },
      { id: 'q_height', heading: 'q取值高度 (m)', align: 'right' },
      { id: 'Kzt', heading: 'Kzt (-)', align: 'right' },
      { id: 'q_z', heading: 'q(z) (kgf/m²)', align: 'right' },
      { id: 'area', heading: '投影面積 (m²)', align: 'right' },
      { id: 'p_net', heading: '等效淨風壓 (kgf/m²)', align: 'right' },
      { id: 'W_Dz', heading: '順風向力 (kgf)', align: 'right' },
      { id: 'W_Lz', heading: '設計橫風向力 (kgf)', align: 'right' },
      { id: 'M_Tz', heading: '扭矩 (kgf-m)', align: 'right' },
      { id: 'W_L', heading: '表面橫向靜力 (kgf)', align: 'right' },
      { id: 'W_V', heading: '鉛直力 (kgf)', align: 'right' },
    ];
    for (let i = levels.length - 1; i >= 0; i--) {
      const lv = levels[i];
      const zAct = lv.z_action ?? lv.z_top;
      const zKey = Number(zAct.toFixed(4));
      const qMin = lv.q_height_min ?? lv.q_height ?? 0;
      const qMax = lv.q_height ?? qMin;
      const qRange = Math.abs(qMax - qMin) < 1e-9 ? fmtNum(qMin) : `${qMin.toFixed(2)}～${qMax.toFixed(2)}`;
      rows.push([
        formatWindFloorLabel(i, levels.length, matchesStoryCount),
        fmtNum(zAct),
        fmtNum(direction.width > 0 ? lv.area / direction.width : 0),
        qRange,
        fmtNum(lv.Kzt, 3),
        fmtNum(lv.q_z),
        fmtNum(lv.area),
        fmtNum(lv.p_net),
        fmtNum(lv.W_Dz, 1),
        fmtNum(cwByZ.get(zKey), 1),
        fmtNum(torByZ.get(zKey), 1),
        fmtNum(lv.W_L_static, 1),
        fmtNum(lv.W_Vz, 1),
      ]);
    }
  } else {
    columns = [
      { id: 'floor', heading: '樓層（層頂）', align: 'center' },
      { id: 'z_floor', heading: '樓層高程 z (m)', align: 'right' },
      { id: 'z_lower', heading: '分擔下界 (m)', align: 'right' },
      { id: 'z_upper', heading: '分擔上界 (m)', align: 'right' },
      { id: 'trib_h', heading: '分擔高度 (m)', align: 'right' },
      { id: 'Kzt', heading: 'Kzt (-)', align: 'right' },
      { id: 'q_z', heading: 'q(z) (kgf/m²)', align: 'right' },
      { id: 'p_w_pos', heading: '迎風面 p₁［正內壓 +GCpi］(kgf/m²)', align: 'right' },
      { id: 'p_l_pos', heading: '背風面 p₂［正內壓 +GCpi］(kgf/m²)', align: 'right' },
      { id: 'p_w_neg', heading: '迎風面 p₁［負內壓 −GCpi］(kgf/m²)', align: 'right' },
      { id: 'p_l_neg', heading: '背風面 p₂［負內壓 −GCpi］(kgf/m²)', align: 'right' },
      { id: 'p_net', heading: '順風向淨風壓 p₁−p₂ (kgf/m²)', align: 'right' },
      { id: 'area', heading: '受風面積 (m²)', align: 'right' },
      { id: 'W_Dz', heading: '順風向力 (kgf)', align: 'right' },
      { id: 'W_Lz', heading: '橫風向力 (kgf)', align: 'right' },
      { id: 'M_Tz', heading: '扭矩 (kgf-m)', align: 'right' },
      { id: 'W_mean', heading: '平均風力 (kgf)', align: 'right' },
    ];
    for (let i = levels.length - 1; i >= 0; i--) {
      const lv = levels[i];
      const zKey = Number(lv.z_top.toFixed(4));
      rows.push([
        formatWindFloorLabel(i, levels.length, true),
        fmtNum(lv.z_top),
        fmtNum(lv.z_bot),
        fmtNum(lv.z_tributary_top ?? lv.z_top),
        fmtNum(lv.tributary_height),
        fmtNum(lv.Kzt, 3),
        fmtNum(lv.q_z),
        fmtNum(lv.p_windward_pos ?? lv.p_windward),
        fmtNum(lv.p_leeward_pos ?? lv.p_leeward),
        fmtNum(lv.p_windward_neg ?? lv.p_windward),
        fmtNum(lv.p_leeward_neg ?? lv.p_leeward),
        fmtNum(lv.p_net),
        fmtNum(lv.area),
        fmtNum(lv.W_Dz, 1),
        fmtNum(cwByZ.get(zKey), 1),
        fmtNum(torByZ.get(zKey), 1),
        fmtNum(lv.W_Dz_mean, 1),
      ]);
    }
  }

  const gVal = directionKey === 'primary' ? result.G : result.G_orth;
  const isFlex = directionKey === 'primary' ? result.is_flexible : result.is_flexible_orth;
  const gSym = !result.open_structure && isFlex ? 'Gf' : 'G';
  const lbRatio = direction.width > 0 ? direction.depth / direction.width : 0;
  const qiPos =
    result.internal_pressure_cases.positive.q_i * result.internal_pressure_cases.positive.GCpi;
  const qiNeg =
    result.internal_pressure_cases.negative.q_i * result.internal_pressure_cases.negative.GCpi;
  const cpSummary =
    !isSurface && direction.cp_windward !== undefined && direction.cp_leeward !== undefined
      ? `表2.4：L/B = ${fmtNum(lbRatio)}，Cp,w = ${fmtNum(direction.cp_windward, 3)}，Cp,l = ${fmtNum(direction.cp_leeward, 3)}｜${gSym} = ${fmtNum(gVal, 3)}，q(h) = ${fmtNum(result.q_h)}，qᵢ(±GCpi) = +${fmtNum(qiPos)} / ${fmtNum(qiNeg)} kgf/m²｜`
      : '';

  const cwBaseShear = cw?.base_shear_L;
  const cwMoment =
    cw?.level_forces && cw.level_forces.length > 0
      ? cw.level_forces.reduce((sum, lv) => sum + lv.W_Lz * lv.z_top, 0)
      : null;
  const cwSummary =
    cwBaseShear !== null && cwBaseShear !== undefined
      ? `橫風向底部剪力 = ${fmtNum(cwBaseShear, 1)} kgf = ${fmtNum(cwBaseShear / 1000, 3)} tf${
          cwMoment !== null ? `；傾倒彎矩 = ${fmtNum(cwMoment, 1)} kgf-m` : ''
        }`
      : '橫風向底部剪力 = 不適用（—）';
  const surfaceStaticCrossSummary =
    isSurface && direction.base_shear_L_static !== undefined
      ? `｜表面橫向靜力底部剪力 = ${fmtNum(direction.base_shear_L_static, 1)} kgf = ${fmtNum(direction.base_shear_L_static / 1000, 3)} tf`
      : '';

  return {
    id: `levels-${directionKey}`,
    title,
    columns,
    rows,
    footer: `${cpSummary}共 ${levels.length} 層（頂高 ${fmtNum(levels[levels.length - 1]?.z_top)} m）｜順風向底部剪力 = ${fmtNum(direction.base_shear_D, 1)} kgf = ${fmtNum(direction.base_shear_D / 1000, 3)} tf；傾倒彎矩 = ${fmtNum(direction.overturning_moment_D, 1)} kgf-m｜${cwSummary}${surfaceStaticCrossSummary}`,
  };
}

function buildSurfaceDetailTable(result: GeneralWindResult): WindTableModel | null {
  if (!result.surface_load_cases || !result.directions) return null;
  const rows: string[][] = [];
  for (const [dirKey, label] of [
    ['primary', 'X 向來風'],
    ['orthogonal', 'Y 向來風'],
  ] as const) {
    const caseName = result.directions[dirKey].governing_case;
    if (!caseName) continue;
    const c = result.surface_load_cases[dirKey][caseName];
    for (const s of c.surfaces) {
      rows.push([
        label,
        caseName,
        s.name,
        fmtNum(s.z),
        fmtNum(s.q_height),
        fmtNum(s.area),
        fmtNum(s.q_external),
        fmtNum(s.Cp, 3),
        fmtNum(s.GCpi_signed, 3),
        fmtNum(s.q_i),
        fmtNum(s.p_external),
        fmtNum(s.pressure),
        fmtNum(s.normal_D, 3),
        fmtNum(s.normal_L, 3),
        fmtNum(s.normal_V, 3),
        fmtNum(s.force_D, 1),
        fmtNum(s.force_L, 1),
        fmtNum(s.force_V, 1),
      ]);
    }
  }

  return {
    id: 'surface-detail',
    title: '逐表面明細',
    columns: [
      { id: 'direction', heading: '方向', align: 'center' },
      { id: 'case', heading: '控制案例', align: 'center' },
      { id: 'name', heading: '表面', align: 'left' },
      { id: 'z', heading: '作用高度 (m)', align: 'right' },
      { id: 'qh', heading: 'q高度 (m)', align: 'right' },
      { id: 'area', heading: '面積 (m²)', align: 'right' },
      { id: 'q', heading: 'q (kgf/m²)', align: 'right' },
      { id: 'Cp', heading: 'Cp (-)', align: 'right' },
      { id: 'GCpi', heading: 'GCpi (-)', align: 'right' },
      { id: 'qi', heading: 'qi (kgf/m²)', align: 'right' },
      { id: 'pe', heading: '外風壓 (kgf/m²)', align: 'right' },
      { id: 'p', heading: '淨風壓 (kgf/m²)', align: 'right' },
      { id: 'nD', heading: 'nD (-)', align: 'right' },
      { id: 'nL', heading: 'nL (-)', align: 'right' },
      { id: 'nV', heading: 'nV (-)', align: 'right' },
      { id: 'FD', heading: 'F_D (kgf)', align: 'right' },
      { id: 'FL', heading: 'F_L (kgf)', align: 'right' },
      { id: 'FV', heading: 'F_V (kgf)', align: 'right' },
    ],
    rows,
    footer: `控制內壓案例下共 ${rows.length} 個表面結果`,
  };
}

function buildLowRiseLevelTable(
  result: LowRiseWindResult,
  directionKey: WindDirectionKey,
  title: string
): WindTableModel {
  const dir = result.directions[directionKey];
  const levels = dir.levels;
  const factor =
    directionKey === 'primary'
      ? (result.crosswind.factor ?? 0)
      : (result.crosswind_orthogonal.factor ?? 0);
  const torsionLevels = result.torsion.level_torsion;
  const rows: string[][] = [];

  for (let i = levels.length - 1; i >= 0; i--) {
    const lv = levels[i];
    const torVal = i < torsionLevels.length ? (torsionLevels[i].S_Tz ?? 0) : 0;
    rows.push([
      formatWindFloorLabel(i, levels.length, true),
      fmtNum(lv.z_top),
      fmtNum(lv.z_bot),
      fmtNum(lv.z_tributary_top),
      fmtNum(lv.tributary_height),
      fmtNum(lv.A_z),
      fmtNum(result.Kzt_h, 3),
      fmtNum(result.IV2),
      fmtNum(result.lambda, 4),
      fmtNum(lv.S_Dz, 1),
      fmtNum(factor * lv.S_Dz, 1),
      fmtNum(torVal, 1),
    ]);
  }

  const cw = directionKey === 'primary' ? result.crosswind : result.crosswind_orthogonal;
  const cwBaseShear = cw.base_shear_L ?? factor * dir.base_shear_D;
  const cwMoment =
    cw.level_forces.length > 0
      ? cw.level_forces.reduce((sum, lv) => sum + lv.W_Lz * lv.z_top, 0)
      : null;

  return {
    id: `levels-${directionKey}`,
    title,
    columns: [
      { id: 'floor', heading: '樓層（層頂）', align: 'center' },
      { id: 'z_floor', heading: '樓層高程 z (m)', align: 'right' },
      { id: 'z_lower', heading: '分擔下界 (m)', align: 'right' },
      { id: 'z_upper', heading: '分擔上界 (m)', align: 'right' },
      { id: 'trib_h', heading: '分擔高度 (m)', align: 'right' },
      { id: 'area', heading: '面積 A_z (m²)', align: 'right' },
      { id: 'Kzt', heading: 'Kzt (-)', align: 'right' },
      { id: 'IV2', heading: '[I·V₁₀(C)]² (m²/s²)', align: 'right' },
      { id: 'lambda', heading: 'λ (-)', align: 'right' },
      { id: 'SD', heading: '順風向力 S_Dz (kgf)', align: 'right' },
      { id: 'SL', heading: '橫風向力 S_Lz (kgf)', align: 'right' },
      { id: 'ST', heading: '扭轉力矩 S_Tz (kgf-m)', align: 'right' },
    ],
    rows,
    footer: `共 ${levels.length} 層（頂高 ${fmtNum(levels[levels.length - 1]?.z_top)} m）｜順風向底部剪力 = ${fmtNum(dir.base_shear_D, 1)} kgf = ${fmtNum(dir.base_shear_D / 1000, 3)} tf；傾倒彎矩 = ${fmtNum(dir.overturning_moment_D, 1)} kgf-m｜橫風向底部剪力 = ${fmtNum(cwBaseShear, 1)} kgf = ${fmtNum(cwBaseShear / 1000, 3)} tf${
      cwMoment !== null ? `；傾倒彎矩 = ${fmtNum(cwMoment, 1)} kgf-m` : ''
    }`,
  };
}

export function buildWindResultTables(result: WindCalculationResult): WindTableModel[] {
  const tables: WindTableModel[] = [buildSummaryTable(result)];
  if (result.method === 'general' && result.open_structure) {
    return tables;
  }
  tables.push(buildBaseForceTable(result));
  if (result.method === 'low_rise') {
    tables.push(
      buildLowRiseLevelTable(result, 'primary', 'X 向來風逐層結果'),
      buildLowRiseLevelTable(result, 'orthogonal', 'Y 向來風逐層結果')
    );
  } else {
    tables.push(
      buildGeneralLevelTable(result, 'primary', 'X 向來風逐層結果'),
      buildGeneralLevelTable(result, 'orthogonal', 'Y 向來風逐層結果')
    );
    const surfaceTable = buildSurfaceDetailTable(result);
    if (surfaceTable) {
      tables.push(surfaceTable);
    }
  }
  return tables;
}
