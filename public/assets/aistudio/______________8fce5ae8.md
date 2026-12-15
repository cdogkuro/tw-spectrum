# 明挖埋地鋼管雙工況變形與結構檢核計算過程
**（工況一：施工回填夯實階段 ／ 工況二：完工通車車輛經過階段）**

本文件整合**施工回填夯實**與**完工後車輛通行**兩種工況於同一套計算流程中，依據 **AWWA M11（Steel Pipe—A Guide for Design and Installation）** 與 **AASHTO LRFD** 規範編寫，可直接作為結構計算書範本或程式／Excel 試算系統之開發規格。

---

## 一、設計依據與檢核項目總覽

埋地鋼管屬**柔性管（Flexible Pipe）**，兩種工況皆須透過同一組結構力學核心，同步完成以下檢核：

1. **徑向變形率檢核（$\Delta x / D$）**：採用修正愛荷華公式（Modified Iowa Formula）。
2. **管壁環向壓應力檢核（$\sigma$）**：防止管壁受壓屈服或壓潰（Wall Crushing / Yield）。
3. **環向挫屈檢核（$q_a$）**：防止薄壁鋼管在覆土與活載重下失穩（Ring Buckling）。
4. **工況一專屬檢核**：管側夯實向上隆起評估（Peaking，$D/t$ 比）與最小安全覆土厚度 $H_{\min}$ 反算。

---

## 二、共用輸入參數（兩工況一致）

建立計算系統時，以下基礎參數僅需輸入一次，並注意**單位統一**（本流程統一採用 $\text{m}$、$\text{kN}$、$\text{kPa}$；$1\text{ MPa} = 1000\text{ kPa}$）：

| 參數類別 | 符號 | 參數說明 | 單位 | 備註／參考值 |
| --- | --- | --- | --- | --- |
| **鋼管幾何** | $D$ | 鋼管平均直徑 | $\text{m}$ | 外徑減一個壁厚，或近似取外徑 |
| **鋼管幾何** | $t$ | 鋼管壁厚 | $\text{m}$ | 不含防腐塗層厚度 |
| **鋼管材料** | $E$ | 鋼材彈性模數 | $\text{kPa}$ | 一般取 $2.06 \times 10^8\text{ kPa}$（$2.06 \times 10^5\text{ MPa}$） |
| **鋼管材料** | $\sigma_y$ | 鋼材降伏強度 | $\text{kPa}$ | 如 SS400 取 $2.45 \times 10^5\text{ kPa}$（$245\text{ MPa}$） |
| **土壤參數** | $\gamma$ | 回填土（含路面）單位重 | $\text{kN/m}^3$ | 一般取 $18 \sim 20\text{ kN/m}^3$ |
| **土壤參數** | $E'$ | 管側回填土反力模數 | $\text{kPa}$ | 依土質與壓實度查表（見附表） |
| **土壤參數** | $K$ | 墊層係數（Bedding Constant） | — | $0.083 \sim 0.110$，保守取 $0.10$ |
| **地下水** | $h_w$ | 管頂上方地下水位高度 | $\text{m}$ | 無地下水時 $h_w = 0$，浮力係數 $R_w = 1.0$ |
| **安全係數** | $FS_y, FS_b$ | 屈服安全係數／挫屈安全係數 | — | 一般取 $FS_y = 2.0$、$FS_b = 2.5$ |

### 前置幾何與剛度計算（共用）

1. **單位管長管壁慣性矩 $I$**：
   $$I = \frac{t^3}{12} \quad (\text{m}^4/\text{m})$$
2. **徑厚比 $D/t$**：
   $$\text{徑厚比} = \frac{D}{t}$$
3. **管體剛度項與土體剛度項（修正愛荷華公式分母）**：
   $$S_{\text{pipe}} = \frac{8EI}{D^3} \quad (\text{kPa}), \qquad S_{\text{soil}} = 0.061 E' \quad (\text{kPa})$$
   $$S_{\text{total}} = \frac{8EI}{D^3} + 0.061 E' \quad (\text{kPa})$$
4. **允許變形率限值 $[\Delta x / D]$（AWWA M11）**：
   - 裸管或柔性塗層（環氧樹脂、PE 等）：$\le 5\%$
   - 水泥砂漿外包＋柔性內襯：$\le 3\%$
   - 水泥砂漿內襯（剛性襯裡）：$\le 2\%$

---

## 三、工況一：施工回填夯實階段計算過程

> **最不利工況原則**：夯實階段須針對「開始使用該型夯實機具時的**臨時最小覆土厚度 $H_1$**」進行檢核（通常為 $0.3\text{ m} \sim 0.8\text{ m}$）。

### 步驟 1-1：計算臨時覆土靜載重 $P_{d1}$
$$P_{d1} = \gamma \cdot H_1 \quad (\text{kPa})$$

### 步驟 1-2：計算夯實機具活載重 $P_{L1}$
1. **等效表面載重 $F_1$**：
   - 靜壓式：$F_1 = F_{\text{static}}$
   - 振動式：$F_1 = F_{\text{static}} \cdot I_f$（振動衝擊係數 $I_f$ 一般取 $1.5 \sim 2.0$；或直接取「鋼輪靜重＋額定激振力」）。
2. **傳遞至管頂之垂直附加應力 $P_{L1}$**：
   $$P_{L1} = \frac{F_1}{(B_1 + \alpha_1 H_1)(L_1 + \alpha_1 H_1)} \quad (\text{kPa})$$
   - $B_1, L_1$：夯實機具接地寬度與長度（$\text{m}$）
   - $\alpha_1$：應力擴散係數（依 AASHTO 取 $1.15$，鬆散未壓實覆土可保守取 $1.0$）

3. **管頂總垂直壓力 $P_{\text{total},1}$**：
   $$P_{\text{total},1} = P_{d1} + P_{L1} \quad (\text{kPa})$$

### 步驟 1-3：計算鋼管徑向變形率（短期載重，$D_{L1} = 1.0$）
$$\frac{\Delta x_1}{D} = \frac{D_{L1} \cdot K \cdot P_{d1} + K \cdot P_{L1}}{\dfrac{8EI}{D^3} + 0.061 E'}$$
$$\Delta x_1 = \left(\frac{\Delta x_1}{D}\right) \cdot D$$
- **檢核條件**：$\dfrac{\Delta x_1}{D} \le \left[\dfrac{\Delta x}{D}\right]$（實務上施工階段建議控制在允許值之 $50\% \sim 70\%$ 以內）。

### 步驟 1-4：管壁環向壓應力檢核
$$\sigma_1 = \frac{P_{\text{total},1} \cdot D}{2t} \le \frac{\sigma_y}{FS_y}$$

### 步驟 1-5：環向挫屈檢核（AWWA M11）
1. 地下水浮力係數：$R_{w1} = 1 - 0.33 \dfrac{h_w}{H_1}$（無地下水時 $R_{w1} = 1.0$；若 $h_w > H_1$ 則取 $h_w = H_1$）。
2. 經驗支承係數：$B'_1 = \dfrac{1}{1 + 4 e^{-0.213 H_1}}$（$H_1$ 單位為 $\text{m}$）。
3. 允許臨界挫屈壓力：
   $$q_{a1} = \frac{1}{FS_b} \sqrt{32 \, R_{w1} \, B'_1 \, E' \, \frac{EI}{D^3}} \quad (\text{kPa})$$
- **檢核條件**：$P_{\text{total},1} \le q_{a1}$。

### 步驟 1-6：管側夯實隆起（Peaking）與最小覆土厚度檢核
- 若 $D/t > 120$：管側分層夯實易造成管體向上隆起，建議於管內設置臨時內支撐（米字撐 / Stulling）並監測管徑變化。
- **最小安全覆土厚度 $H_{\min}$**：將 $H_1$ 由 $0.3\text{ m}$ 起以每次遞增 $0.1\text{ m}$ 代入步驟 1-1 至 1-5，找出同時滿足變形率、壓應力與挫屈檢核的最小 $H_1$ 即為 $H_{\min}$。

---

## 四、工況二：完工通車車輛經過階段計算過程

> **長期營運原則**：採用最終設計覆土深度 $H_2$（路面表面至管頂），以標準設計車輛（如 AASHTO **HS20-44 / HL-93**）或特定重車檢核，且**撓度滯後係數 $D_{L2}$ 僅乘於長期覆土靜載重 $P_{d2}$，不乘於瞬時車輛活載重 $P_{L2}$**。

### 步驟 2-1：計算最終覆土靜載重 $P_{d2}$
$$P_{d2} = \gamma \cdot H_2 \quad (\text{kPa})$$

### 步驟 2-2：計算車輛活載重 $P_{L2}$（AASHTO LRFD 法）
1. **設計輪組參數**（以標準 HS20-44 / HL-93 單重軸 $145\text{ kN}$ 為例）：
   - 單側雙輪組重：$P_w = 72.5\text{ kN}$
   - 輪胎接地尺寸：寬 $b_0 = 0.51\text{ m}$、長 $l_0 = 0.25\text{ m}$
   - 同軸左右輪中心距：$S_w = 1.80\text{ m}$
2. **動力衝擊係數 $IM$**：
   $$IM = \max\Big(0,\; 0.33 \times (1 - 0.41 H_2)\Big)$$
   *（當 $H_2 \ge 2.44\text{ m}$ 時，$IM = 0$）*
3. **應力擴散尺寸與多輪重疊判斷**（$\text{LLDF}$ 良好回填土取 $1.15$，一般土質取 $1.0$）：
   $$b_{\text{spread}} = b_0 + \text{LLDF} \cdot H_2, \qquad l_{\text{spread}} = l_0 + \text{LLDF} \cdot H_2$$
   - **情況 A（無重疊，$b_{\text{spread}} \le S_w$）**：
     $$P_{L2} = \frac{P_w \cdot (1 + IM)}{b_{\text{spread}} \cdot l_{\text{spread}}} \quad (\text{kPa})$$
   - **情況 B（同軸左右輪擴散區重疊，$b_{\text{spread}} > S_w$）**：
     $$b_{\text{total}} = S_w + b_{\text{spread}}$$
     $$P_{L2} = \frac{2 P_w \cdot (1 + IM)}{b_{\text{total}} \cdot l_{\text{spread}}} \quad (\text{kPa})$$
   *（註：若為多車道極深覆土或雙聯軸車輛，亦同原則檢核軸距方向與相鄰車道之重疊面積。）*
4. **管頂總垂直壓力 $P_{\text{total},2}$**：
   $$P_{\text{total},2} = P_{d2} + P_{L2} \quad (\text{kPa})$$

### 步驟 2-3：計算鋼管長期徑向變形率（$D_{L2} = 1.0 \sim 1.5$，常用 $1.25$ 或 $1.5$）
$$\frac{\Delta x_2}{D} = \frac{D_{L2} \cdot K \cdot P_{d2} + K \cdot P_{L2}}{\dfrac{8EI}{D^3} + 0.061 E'}$$
$$\Delta x_2 = \left(\frac{\Delta x_2}{D}\right) \cdot D$$
- **檢核條件**：$\dfrac{\Delta x_2}{D} \le \left[\dfrac{\Delta x}{D}\right]$。

### 步驟 2-4：管壁環向壓應力檢核
$$\sigma_2 = \frac{P_{\text{total},2} \cdot D}{2t} \le \frac{\sigma_y}{FS_y}$$

### 步驟 2-5：環向挫屈檢核
1. 地下水浮力係數：$R_{w2} = 1 - 0.33 \dfrac{h_w}{H_2}$（無地下水時 $R_{w2} = 1.0$）。
2. 經驗支承係數：$B'_2 = \dfrac{1}{1 + 4 e^{-0.213 H_2}}$。
3. 允許臨界挫屈壓力：
   $$q_{a2} = \frac{1}{FS_b} \sqrt{32 \, R_{w2} \, B'_2 \, E' \, \frac{EI}{D^3}} \quad (\text{kPa})$$
- **檢核條件**：$P_{\text{total},2} \le q_{a2}$。

---

## 五、雙工況計算範例（完整數值示範）

### 1. 假設工程條件
- **鋼管**：外徑 $D = 1.20\text{ m}$（$1200\text{ mm}$）、壁厚 $t = 0.012\text{ m}$（$12\text{ mm}$）、SS400（$\sigma_y = 245\text{ MPa}$）、$E = 2.06 \times 10^5\text{ MPa}$、環氧樹脂柔性內襯（允許變形率 $5\%$；若為水泥砂漿內襯則為 $2\%$）。
- **土壤**：良好級配砂礫石壓實度 $95\%$，$\gamma = 19\text{ kN/m}^3$、$E' = 14\text{ MPa}$（$14{,}000\text{ kPa}$）、$K = 0.10$、無地下水（$R_w = 1.0$）。
- **工況一（回填夯實）**：臨時覆土 $H_1 = 0.50\text{ m}$，採用中型振動壓路機（鋼輪靜重 $60\text{ kN}$、$I_f = 1.5 \Rightarrow F_1 = 90\text{ kN}$，接地 $B_1 = 2.0\text{ m}, L_1 = 0.3\text{ m}$，$\alpha_1 = 1.15$），$D_{L1} = 1.0$。
- **工況二（完工通車）**：最終覆土 $H_2 = 1.50\text{ m}$，HS20-44 標準車輛（$P_w = 72.5\text{ kN}$、$b_0 = 0.51\text{ m}$、$l_0 = 0.25\text{ m}$、$S_w = 1.80\text{ m}$、$\text{LLDF} = 1.15$），$D_{L2} = 1.25$。

### 2. 共用剛度計算
- $I = \dfrac{0.012^3}{12} = 1.44 \times 10^{-7}\text{ m}^4/\text{m}$
- $D/t = \dfrac{1.20}{0.012} = 100 \le 120$（管側夯實隆起風險可控）
- $S_{\text{pipe}} = \dfrac{8 \times 2.06 \times 10^8 \times 1.44 \times 10^{-7}}{1.20^3} = 137.33\text{ kPa}$
- $S_{\text{soil}} = 0.061 \times 14{,}000 = 854.00\text{ kPa}$
- $S_{\text{total}} = 137.33 + 854.00 = 991.33\text{ kPa}$

### 3. 工況一計算過程（$H_1 = 0.50\text{ m}$）
- $P_{d1} = 19 \times 0.50 = 9.50\text{ kPa}$
- $P_{L1} = \dfrac{90}{(2.0 + 1.15 \times 0.50)(0.3 + 1.15 \times 0.50)} = \dfrac{90}{2.575 \times 0.875} = 39.94\text{ kPa}$
- $P_{\text{total},1} = 9.50 + 39.94 = 49.44\text{ kPa}$
- $\dfrac{\Delta x_1}{D} = \dfrac{1.0 \times 0.10 \times 9.50 + 0.10 \times 39.94}{991.33} = 0.499\%$（$\Delta x_1 = 5.99\text{ mm}$）$\le 2\% / 5\%$ **→ OK**
- $\sigma_1 = \dfrac{49.44 \times 1.20}{2 \times 0.012} = 2{,}472\text{ kPa} = 2.47\text{ MPa} \le \dfrac{245}{2.0} = 122.50\text{ MPa}$ **→ OK**
- $B'_1 = \dfrac{1}{1 + 4 e^{-0.213 \times 0.50}} = 0.2176$
- $q_{a1} = \dfrac{1}{2.5}\sqrt{32 \times 1.0 \times 0.2176 \times 14{,}000 \times \dfrac{2.06 \times 10^8 \times 1.44 \times 10^{-7}}{1.20^3}} = 517.44\text{ kPa} \ge 49.44\text{ kPa}$ **→ OK**

### 4. 工況二計算過程（$H_2 = 1.50\text{ m}$）
- $P_{d2} = 19 \times 1.50 = 28.50\text{ kPa}$
- $IM = 0.33 \times (1 - 0.41 \times 1.50) = 0.1271$（$12.71\%$）
- 擴散寬度 $b_{\text{spread}} = 0.51 + 1.15 \times 1.50 = 2.235\text{ m} > S_w = 1.80\text{ m}$（**發生重疊**）
  - 合併寬度 $b_{\text{total}} = 1.80 + 2.235 = 4.035\text{ m}$
  - 擴散長度 $l_{\text{spread}} = 0.25 + 1.15 \times 1.50 = 1.975\text{ m}$
- $P_{L2} = \dfrac{2 \times 72.5 \times (1 + 0.1271)}{4.035 \times 1.975} = 20.51\text{ kPa}$
- $P_{\text{total},2} = 28.50 + 20.51 = 49.01\text{ kPa}$
- $\dfrac{\Delta x_2}{D} = \dfrac{1.25 \times 0.10 \times 28.50 + 0.10 \times 20.51}{991.33} = 0.566\%$（$\Delta x_2 = 6.79\text{ mm}$）$\le 2\% / 5\%$ **→ OK**
- $\sigma_2 = \dfrac{49.01 \times 1.20}{2 \times 0.012} = 2{,}451\text{ kPa} = 2.45\text{ MPa} \le 122.50\text{ MPa}$ **→ OK**
- $B'_2 = \dfrac{1}{1 + 4 e^{-0.213 \times 1.50}} = 0.2560$
- $q_{a2} = \dfrac{1}{2.5}\sqrt{32 \times 1.0 \times 0.2560 \times 14{,}000 \times \dfrac{2.06 \times 10^8 \times 1.44 \times 10^{-7}}{1.20^3}} = 561.27\text{ kPa} \ge 49.01\text{ kPa}$ **→ OK**

### 5. 雙工況檢核結果彙整表

| 檢核項目 | 工況一：回填夯實（$H_1 = 0.5\text{ m}$） | 工況二：完工通車（$H_2 = 1.5\text{ m}$） | 允許限值 | 判定 |
| --- | --- | --- | --- | --- |
| 覆土靜載重 $P_d$ | $9.50\text{ kPa}$ | $28.50\text{ kPa}$ | — | — |
| 活載重壓力 $P_L$ | $39.94\text{ kPa}$ | $20.51\text{ kPa}$ | — | — |
| 總垂直壓力 $P_{\text{total}}$ | $49.44\text{ kPa}$ | $49.01\text{ kPa}$ | — | — |
| 徑向變形率 $\Delta x / D$ | $0.499\%$（$5.99\text{ mm}$） | $0.566\%$（$6.79\text{ mm}$） | $\le 2\% \sim 5\%$ | **OK** |
| 管壁環向壓應力 $\sigma$ | $2.47\text{ MPa}$ | $2.45\text{ MPa}$ | $\le 122.50\text{ MPa}$ | **OK** |
| 允許挫屈壓力 $q_a$ | $517.44\text{ kPa}$ | $561.27\text{ kPa}$ | $q_a \ge P_{\text{total}}$ | **OK** |

---

## 附表：管側回填土反力模數 $E'$ 參考值（AWWA M11 / Howard）

| 回填土分類 | 傾倒未夯實（$\text{MPa}$） | 輕度夯實 $<85\%$（$\text{MPa}$） | 中度夯實 $85\%\sim 95\%$（$\text{MPa}$） | 高度夯實 $>95\%$（$\text{MPa}$） |
| --- | --- | --- | --- | --- |
| 細粒土（黏土／粉土，CL, ML） | $0.3 \sim 0.7$ | $1.4$ | $2.8$ | $6.9$ |
| 含細料之砂／礫石（SM, SC, GM, GC） | $0.7 \sim 1.4$ | $2.8$ | $6.9$ | $13.8$ |
| 乾淨砂／級配礫石（SW, SP, GW, GP） | $1.4$ | $6.9$ | $13.8$ | $20.7$ |
| 碎石（Crushed Rock） | $6.9$ | $20.7$ | $20.7$ | $20.7$ |

> *單位換算提醒：代入本文件公式時，請將表中 $E'$（$\text{MPa}$）乘以 $1000$ 換算為 $\text{kPa}$。*
