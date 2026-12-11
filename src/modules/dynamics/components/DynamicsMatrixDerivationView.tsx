import React, { useMemo } from 'react';
import { MathBlock, MathInline } from '../../frame/components/MathFormula';
import { G_ACCEL } from '../engine/dynamicsSolver';
import type {
  DynamicsAnalysisResult,
  DynamicsUnitSystem,
} from '../types/dynamics';

interface DynamicsMatrixDerivationViewProps {
  result: DynamicsAnalysisResult;
  unitSystem: DynamicsUnitSystem;
}

function formatMatrixTex(mat: number[][], decimals = 1, scale = 1): string {
  const rows = mat.map((row) =>
    row
      .map((val) => {
        const scaled = val * scale;
        const clean = Math.abs(scaled) < 1e-7 ? 0 : scaled;
        return clean === 0 ? '0' : clean.toFixed(decimals);
      })
      .join(' & ')
  );
  return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix}`;
}

export const DynamicsMatrixDerivationView: React.FC<DynamicsMatrixDerivationViewProps> = ({
  result,
  unitSystem,
}) => {
  const isTf = unitSystem === 'tf-m';
  const kUnit = isTf ? 'tf/m' : 'kN/m';
  const kScale = isTf ? 1 / G_ACCEL : 1;
  const n = result.storyCount;

  const showCompactMatrices = n <= 8;

  const { texM, texK, texPhi, texOrthoM } = useMemo(() => {
    if (!showCompactMatrices) {
      return { texM: '', texK: '', texPhi: '', texOrthoM: '' };
    }
    const phiMat: number[][] = Array.from({ length: n }, (_, row) =>
      result.modes.map((m) => m.phi[row])
    );
    return {
      texM: `[M] = ${formatMatrixTex(result.massMatrix, 2, 1)} \\;\\text{ton}`,
      texK: `[K] = ${formatMatrixTex(result.stiffnessMatrix, 0, kScale)} \\;\\text{${kUnit}}`,
      texPhi: `[\\Phi] = ${formatMatrixTex(phiMat, 3, 1)}`,
      texOrthoM: `[\\Phi]^T [M] [\\Phi] = ${formatMatrixTex(result.orthogonalityM, 2, 1)}`,
    };
  }, [result, n, kScale, kUnit, showCompactMatrices]);

  return (
    <div className="space-y-4">
      {/* Step 1: Equation of Motion, [M] and [K] */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            一、多層剪力屋架運動方程式、質量矩陣 [M] 與勁度矩陣 [K]
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            採用剛性樓板剪力屋架假設（每層 1 個水平側移自由度 u_i，由 1F 排序至 {n}F 頂層），質量 m_i = W_i / g（g = 9.80665 m/s²）。
          </p>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
          <MathBlock tex="[M]\{\ddot{u}\} + [C]\{\dot{u}\} + [K]\{u\} = -[M]\{1\}\ddot{u}_g(t)" />
        </div>

        {showCompactMatrices ? (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-3 overflow-x-auto dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                質量矩陣 [M]（對角集中質量，單位 ton = kN·s²/m）
              </div>
              <MathBlock tex={texM} />
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3 overflow-x-auto dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                勁度矩陣 [K]（三對角剪力屋架，單位 {kUnit}）
              </div>
              <MathBlock tex={texK} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2 text-xs">
            <MatrixScrollTable
              title="質量矩陣 [M] (ton)"
              matrix={result.massMatrix}
              decimals={2}
              scale={1}
            />
            <MatrixScrollTable
              title={`勁度矩陣 [K] (${kUnit})`}
              matrix={result.stiffnessMatrix}
              decimals={0}
              scale={kScale}
            />
          </div>
        )}
      </section>

      {/* Step 2: Eigenproblem, Mode Shape Matrix & Orthogonality */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            二、廣義特徵值求解、振形矩陣 [Φ] 與正交性檢核
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            經對稱轉換 <MathInline tex="[A]=[M]^{-1/2}[K][M]^{-1/2}" /> 執行 Cyclic Jacobi 特徵值分解，所有非對角正交項皆精確收斂至 0。
          </p>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
          <MathBlock tex="\det\!\left([K] - \omega_n^2 [M]\right) = 0, \qquad \{\phi_m\}^T [M] \{\phi_n\} = 0 \;\;(m \neq n)" />
        </div>

        {showCompactMatrices ? (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-3 overflow-x-auto dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                振形矩陣 [Φ]（每一行對應一階振態，由 1F 至 {n}F）
              </div>
              <MathBlock tex={texPhi} />
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3 overflow-x-auto dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                質量正交性驗證 [Φ]ᵀ[M][Φ] = diag(M_n*)
              </div>
              <MathBlock tex={texOrthoM} />
            </div>
          </div>
        ) : (
          <MatrixScrollTable
            title="質量正交性驗證 [Φ]ᵀ[M][Φ] (ton)"
            matrix={result.orthogonalityM}
            decimals={2}
            scale={1}
          />
        )}
      </section>

      {/* Step 3: Participation Factors & CQC Correlation Matrix */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            三、振態參與係數 Γ_n、有效模態質量與 Der Kiureghian CQC 相關係數矩陣 [ρ_ij]
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            當相鄰振態頻率比 r = ω_j / ω_i 接近 1 時，跨模態相關係數 ρ_ij 顯著大於 0（橘色標記），此時 CQC 較 SRSS 更精確。
          </p>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
          <MathBlock tex="\Gamma_n = \frac{\{\phi_n\}^T [M] \{1\}}{\{\phi_n\}^T [M] \{\phi_n\}}, \quad M_n^{\text{eff}} = \frac{\left(\{\phi_n\}^T [M] \{1\}\right)^2}{M_n^*}, \quad \rho_{ij} = \frac{8\xi^2(1+r)r^{3/2}}{(1-r^2)^2 + 4\xi^2 r(1+r)^2}" />
        </div>

        <div className="max-h-[420px] overflow-auto">
          <table className="w-full border-collapse text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-2.5 py-2 text-left font-sans font-semibold">
                  ρ_ij (ξ={result.spectrum.dampingPct}%)
                </th>
                {result.modes.map((m) => (
                  <th key={`rh-${m.modeNumber}`} className="px-2 py-2 text-right font-semibold">
                    M{m.modeNumber}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {result.cqcRhoMatrix.map((row, i) => (
                <tr key={`rr-${i}`}>
                  <td className="px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-300">
                    M{i + 1} (T={result.modes[i].periodSec.toFixed(2)}s)
                  </td>
                  {row.map((val, j) => {
                    const isDiag = i === j;
                    const isCoupled = !isDiag && val >= 0.12;
                    return (
                      <td
                        key={`rc-${i}-${j}`}
                        className={`px-2 py-1.5 text-right ${
                          isDiag
                            ? 'bg-blue-50/80 font-bold text-blue-700 dark:bg-sky-950/50 dark:text-sky-300'
                            : isCoupled
                              ? 'bg-amber-100/80 font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {val.toFixed(3)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const MatrixScrollTable: React.FC<{
  title: string;
  matrix: number[][];
  decimals: number;
  scale: number;
}> = ({ title, matrix, decimals, scale }) => (
  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-950/40">
    <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
      {title}
    </div>
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full border-collapse text-[11px] font-mono tabular-nums">
        <tbody>
          {matrix.map((row, i) => (
            <tr key={i} className="border-b border-slate-100 last:border-b-0 dark:border-slate-800">
              <td className="bg-slate-50/70 px-2 py-1 font-bold text-slate-500 dark:bg-slate-900">
                {i + 1}F
              </td>
              {row.map((v, j) => {
                const sv = Math.abs(v * scale) < 1e-7 ? 0 : v * scale;
                return (
                  <td
                    key={j}
                    className={`px-2 py-1 text-right ${
                      i === j
                        ? 'font-bold text-slate-900 dark:text-white'
                        : sv !== 0
                          ? 'text-blue-700 dark:text-sky-400'
                          : 'text-slate-300 dark:text-slate-700'
                    }`}
                  >
                    {sv === 0 ? '0' : sv.toFixed(decimals)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);
