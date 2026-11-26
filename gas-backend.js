/**
 * 清華大學足球冬令營 2027 — Google Apps Script 後端
 *
 * 部署步驟：
 * 1. Google Sheet 第一列欄位標題（共 33 欄，與下方 appendRow 順序一致）：
 *    報名時間 | 梯次 | 時段 | 學員姓名 | 性別 | 年齡 | 年級 | 收信信箱 | 緊急聯絡人 | 緊急聯絡人電話 | 繳款人姓名 | 繳款人電話 | 繳款人信箱 | 優惠身份 | 推薦人 | 午餐 | 飲食禁忌 | 狀態 | 團報成員 | 衣服尺寸 | 備註 | 照片同意 | 健康狀況 | 健康說明 | 緊急醫療授權 | 法定代理人聲明 | 繳費通知 | 行前通知 | 系統訊息 | 特約公司 | 員工識別號 | 員工姓名 | 公司信箱
 *
 *    🔴 2026-11-20 新增第 3 欄「時段」（上午班／下午班／全天班）。
 *       這一欄**插在中間**，與其他新增欄位的作法相反 —— 刻意與清大羽球的欄位順序
 *       對齊（兩站的 Sheet 長得一樣，點名表與報表才能共用）。當時足球 0 筆報名，
 *       插欄沒有資料位移風險。
 *       ⚠️ **Sheet 必須先插欄，再部署這一版**：ensureColumns_() 只會在最右邊補欄，
 *          不會自己插中間。順序反了的話每一筆報名都會失敗（會丟明確錯誤，不會寫錯位）。
 *          懶得手動插的話，部署後先跑一次 migrateAddSlotColumn()。
 *
 *    ⚠️ 2026-11-18 新增最後四欄（特約公司／員工識別號／員工姓名／公司信箱）。
 *       刻意加在「最右邊」而不是插在優惠身份後面：既有資料不會位移，
 *       點名表／金流等分頁若有參照本表的欄位也不會跑掉。
 *       欄位不足時 ensureColumns_() 會自己補欄補標題，不需要人工先插欄。
 *
 *    ⚠️ 2026-08-17 新增第 14 欄「推薦人」。若 Sheet 已有報名資料，
 *       請用「插入 1 欄」而不是直接改標題，否則第 14 欄之後的既有資料會全部錯位。
 * 2. Sheet 上方選 擴充功能 → Apps Script，貼上本檔案全部內容
 * 3. 修改下方 CONFIG 的 SHEET_ID（網址中 /d/ 和 /edit 之間那串）
 * 4. 部署 → 新增部署作業 → 類型選「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 * 5. 複製 Web App URL，貼到 signup.html 的 GAS_URL
 *
 * 狀態欄位邏輯（2026-11-20 起依「時段」計算，與清大羽球一致）：
 * - 名額以時段為單位，每個時段上限 CONFIG.CAPACITY 人。
 * - 全天班同時佔用上午與下午兩個時段的名額。
 * - 報名時段還有空位 → 狀態「正取」，寄報名確認信
 * - 報名時段已額滿   → 狀態「候補」，寄候補通知信（全天班只要有一邊滿就候補）
 */
const CONFIG = {
  SHEET_ID: 'YOUR_SHEET_ID_HERE',       // TODO: 換成實際 Sheet ID（只在 Apps Script 填，不要 commit）
  SHEET_NAME: '報名名單',                 // 分頁名稱
  CAPACITY: 25,                          // 每個時段的正取上限（不是三時段合計）
  MIN_OPEN: 12,                          // 開班門檻：任一時段的佔用數達此值即可開班
  CAMP_NAME: '清華大學足球冬令營 2027',
  CAMP_DATE: '2027/1/25（一）– 1/29（五）',
  // 全天班的時間。半天班的時間由 slotScheduleText_() 依時段給，不吃這個值。
  CAMP_TIME: '每日 09:00–17:00（08:30 起開放報到，12:00–14:00 午休）',
  REPLY_EMAIL: 'stayyoung985@gmail.com',
  // 早鳥截止（含當日）。此日期前完成報名者，不限身份適用優惠價
  EARLY_BIRD_DEADLINE: '2026-11-22T23:59:59+08:00',
  // 定價（2026-11-20 起分三種時段）。兩道折扣互相獨立、可以疊加，各減該時段的 STEP：
  //   ① 優惠身份：早鳥 / 團報 / 清大教職員 / 特約企業員工（四擇一，彼此不疊加）
  //   ② 推薦人：報名表填了推薦人姓名
  //   全天 7500 → 7000 → 6500（各 −500）
  //   上午 3750 → 3500 → 3250（各 −250）
  //   下午 4000 → 3750 → 3500（各 −250；下午班含點心與實戰賽，比上午貴 250）
  // ⚠️ 全天價刻意低於「上午＋下午」合計（7500 < 7750），三個層級都便宜 250，
  //    不能讓家長分兩筆半天報名反而更便宜。改價時務必維持這個關係。
  // 📉 2026-11-26 全面調降（Ryan 決定）：原價 8500／4250／4500 → 7500／3750／4000。
  //    原因是清大廣告約 300 次落地頁瀏覽只有 1 筆報名，比台大貴約 25%。STEP 不變。
  PRICE: {
    FULL: { BASE: 7500, STEP: 500 },
    AM:   { BASE: 3750, STEP: 250 },
    PM:   { BASE: 4000, STEP: 250 }
  },
  // 個資保留期限。報名表上寫「活動結束後六個月內刪除」，這個值就是那個承諾的到期日
  //（營期 1/29 結束 + 6 個月）。purgeOldData() 會拿它當刪除基準。
  DATA_PURGE_AFTER: '2027-07-29T00:00:00+08:00',
  // 全域流量上限：每分鐘最多幾筆報名。正常招生不可能超過，超過幾乎必然是腳本灌資料。
  MAX_SUBMITS_PER_MINUTE: 12,
  // LINE 官方帳號（對外諮詢用）。⚠️ 這個不是機密值：本來就是要公開給家長加的，
  //    可以 commit。2026-11-26 起對外不再公開個人手機號碼，一律導到這裡。
  LINE_OA_URL: 'https://lin.ee/74XmVvJ',
  // 家長 LINE 社群邀請連結。⚠️ 真值只填在 Apps Script，不要 commit 進 public repo
  //    （這是可公開加入的邀請網址，落在公開 repo 等於任何人都能加進家長群）。
  //    維持佔位字串時，確認信會自動略過整段 LINE 說明，不會寄出壞掉的連結。
  LINE_GROUP_URL: 'YOUR_LINE_GROUP_URL_HERE',
  // ⚠️ 本營隊的繳費「由學校端寄送與收款」，不使用本系統的繳費通知功能。
  //    ACCOUNT_NAME 刻意維持「（測試）」開頭，讓 paymentIsPlaceholder() 一直成立，
  //    sendPaymentNotice() 會直接中止，避免誤觸把個人帳戶寄給家長。
  //    若之後改為自行收款，才把戶名換成真實姓名。
  PAYMENT: {
    BANK: '國泰世華銀行 013',
    ACCOUNT_NAME: '（測試）足球營繳費由學校辦理，本系統不寄繳費通知',
    ACCOUNT_NO: '699522993691',
    DEADLINE_DAYS: 7
  }
};
// 欄位索引（0-based，對應 Sheet 欄位順序）
const COL = {
  // 2026-11-20 起第 3 欄是「時段」，之後所有欄位都往後移一格
  TIME: 0, SESSION: 1, SLOT: 2, STUDENT: 3, GENDER: 4, AGE: 5, GRADE: 6,
  EMAIL: 7, EMG_NAME: 8, EMG_PHONE: 9,
  PAYER_NAME: 10, PAYER_PHONE: 11, PAYER_EMAIL: 12,
  DISCOUNT: 13, REFERRER: 14, LUNCH: 15, DIET: 16, STATUS: 17,
  GROUP: 18, SHIRT: 19, NOTES: 20, PHOTO: 21,
  HEALTH: 22, HEALTH_DETAIL: 23, MEDICAL: 24, GUARDIAN: 25,
  // 特約合作企業（2026-11-18 新增，接在系統訊息之後）
  PARTNER: 29, EMP_ID: 30, EMP_NAME: 31, EMP_EMAIL: 32
};
const NOTICE_COL  = 27;   // 繳費通知（1-based）
const PRECAMP_COL = 28;   // 行前通知（1-based）
const SYSMSG_COL  = 29;   // 系統訊息（1-based）

// 標題列應有的 33 欄，順序即寫入順序。checkSetup() 會拿它逐欄比對。
const EXPECTED_HEADERS = [
  '報名時間','梯次','時段','學員姓名','性別','年齡','年級','收信信箱','緊急聯絡人','緊急聯絡人電話',
  '繳款人姓名','繳款人電話','繳款人信箱','優惠身份','推薦人','午餐','飲食禁忌','狀態','團報成員','衣服尺寸',
  '備註','照片同意','健康狀況','健康說明','緊急醫療授權','法定代理人聲明','繳費通知','行前通知','系統訊息',
  '特約公司','員工識別號','員工姓名','公司信箱'
];

// ⚠️ 以下字串必須與 signup.html 的 <input name="slot"> 的 value 逐字相同，
//    否則白名單驗證會把正常報名擋掉。改一邊就要改另一邊。
//    與清大羽球（summarcamp）用同一組字串，兩站 Sheet 可以互相比對。
const SLOT_AM   = '上午班（09:00–12:00）';
const SLOT_PM   = '下午班（14:00–17:00）';
const SLOT_FULL = '全天班（09:00–17:00）';
const VALID_SLOTS = [SLOT_AM, SLOT_PM, SLOT_FULL];

/** 時段 → 價目表那一組。認不出來一律當全天（最貴，不會少收） */
function priceForSlot_(slot) {
  const s = String(slot || '').trim();
  if (s === SLOT_AM) return CONFIG.PRICE.AM;
  if (s === SLOT_PM) return CONFIG.PRICE.PM;
  return CONFIG.PRICE.FULL;
}

/** 時段 → 短名稱（信件開頭用，避免「（全天班（09:00–17:00））」雙層括號） */
function slotShortName_(slot) {
  const s = String(slot || '').trim();
  if (s === SLOT_AM) return '上午班';
  if (s === SLOT_PM) return '下午班';
  return '全天班';
}

/** 時段 → 信裡要寫的時間。吃的是 Sheet 上的完整時段字串。 */
function slotScheduleText_(slot) {
  const s = String(slot || '').trim();
  if (s === SLOT_AM) return '上午班 09:00–12:00（08:00 起可提早送達）';
  if (s === SLOT_PM) return '下午班 14:00–17:00（最晚 18:00 接回）';
  return '全天班 09:00–17:00（08:00 起可提早送達，最晚 18:00 接回，12:00–14:00 午休）';
}

/** 半天班不提供代訂午餐 */
function isHalfDay_(slot) {
  const s = String(slot || '').trim();
  return s === SLOT_AM || s === SLOT_PM;
}

// ── 綜合班（2026-11-21 新增）────────────────────────────────────────
// 綜合班＝上午一邊、下午另一邊（另一半是清大羽球冬令營）。
// 在「這一張 Sheet」上，綜合班就是一筆正常的半天班報名 —— 時段、名額、計價全部照半天班走，
// 所以時段白名單、countSlots_、priceForSlot_ 都不必動，備註欄會標上【綜合班】。
// 唯一的差別：孩子整天都在校區（中午由教練照管、與全天班同一個午休空間），
// 所以半天班「不提供代訂午餐」這條規則對綜合班要放行，否則家長勾了代訂會被清掉。
// 值必須與 signup.html 時段卡的 data-combo 逐字相同。
const VALID_COMBOS = ['FB_AM_BD_PM', 'BD_AM_FB_PM'];
function isCombo_(combo) {
  return VALID_COMBOS.indexOf(String(combo || '').trim()) >= 0;
}

/**
 * 計算各時段目前的「正取」佔用數（只算同一梯次）。
 *
 * 全天班同時佔用上午與下午，所以 amOcc = 上午 + 全天、pmOcc = 下午 + 全天。
 * 取消者（狀態不是「正取」）不佔名額。
 */
function countSlots_(rows, session) {
  let am = 0, pm = 0, full = 0;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][COL.SESSION]).trim() !== String(session).trim()) continue;
    if (String(rows[i][COL.STATUS]).trim() !== '正取') continue;
    const slot = String(rows[i][COL.SLOT]).trim();
    if (slot === SLOT_AM) am++;
    else if (slot === SLOT_PM) pm++;
    else if (slot === SLOT_FULL) full++;
  }
  return { am: am, pm: pm, full: full, amOcc: am + full, pmOcc: pm + full };
}

/** 報這個時段會不會變成候補 */
function isWaitlisted_(slot, c) {
  if (slot === SLOT_AM) return c.amOcc >= CONFIG.CAPACITY;
  if (slot === SLOT_PM) return c.pmOcc >= CONFIG.CAPACITY;
  // 全天班要同時佔上午與下午，任一邊滿了就只能候補
  return c.amOcc >= CONFIG.CAPACITY || c.pmOcc >= CONFIG.CAPACITY;
}

/** 這筆報名在該時段是第幾位（通知信用，讓自己一眼看出擠不擠） */
function seqInSlot_(slot, c) {
  if (slot === SLOT_AM) return c.amOcc + 1;
  if (slot === SLOT_PM) return c.pmOcc + 1;
  return Math.max(c.amOcc, c.pmOcc) + 1;
}

/**
 * 確保 Sheet 欄數與 EXPECTED_HEADERS 一致。
 *
 * 只做一件事：**在最右邊補欄、補標題**。永遠不插中間、不改既有標題、不刪欄，
 * 所以既有報名資料不會位移，其他分頁對本表的參照也不會跑掉。
 * 前面的標題與 EXPECTED_HEADERS 不一致時直接丟錯 —— 那代表有人動過欄位順序，
 * 這種情況要人工確認，不能讓程式自己猜著修。
 */
function ensureColumns_(sheet) {
  const need = EXPECTED_HEADERS.length;
  // 舊版（2026-11-20 之前）第 3 欄是「學員姓名」。先認出這個情況給明確指示，
  // 否則下面的逐欄比對只會丟「第 3 欄應為時段」，看不出來該怎麼修。
  const probe = sheet.getLastColumn() >= 3
    ? String(sheet.getRange(1, 3).getValue()).trim() : '';
  if (probe === '學員姓名') {
    throw new Error('這張 Sheet 還是舊版欄位（第 3 欄是「學員姓名」）。' +
                    '2026-11-20 起第 3 欄要是「時段」。請在第 3 欄插入一欄、標題填「時段」，' +
                    '或直接執行 migrateAddSlotColumn() 由程式插。插完再重試。');
  }
  const maxCols = sheet.getMaxColumns();
  if (maxCols < need) sheet.insertColumnsAfter(maxCols, need - maxCols);
  const lastCol = sheet.getLastColumn();
  const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  for (let i = 0; i < headers.length && i < need; i++) {
    const h = String(headers[i]).trim();
    if (h && h !== EXPECTED_HEADERS[i]) {
      throw new Error('標題列第 ' + (i + 1) + ' 欄是「' + h + '」，應為「' + EXPECTED_HEADERS[i] +
                      '」。欄位順序被動過，請先人工確認 Sheet，程式不會自動修。');
    }
  }
  if (headers.length < need) {
    const add = EXPECTED_HEADERS.slice(headers.length);
    sheet.getRange(1, headers.length + 1, 1, add.length).setValues([add]);
  }
}


/**
 * 一次性：在第 3 欄插入「時段」欄（2026-11-20 新增半天班用）。
 *
 * 只在「第 3 欄標題剛好是學員姓名」時才動手，跑第二次會直接說已經做過了。
 * 插欄會讓第 3 欄之後的既有資料整列右移一格 —— 這是對的，因為標題也一起右移。
 * 已有的報名列在新的「時段」欄會是空白，需要人工補；足球在導入時是 0 筆，不會遇到。
 *
 * ⚠️ 這支會改 Sheet 結構。手動在 Google Sheet 上插欄是等價的，想自己插就不用跑這支。
 */
function migrateAddSlotColumn() {
  const sheet = getSheet_();
  const h3 = String(sheet.getRange(1, 3).getValue()).trim();
  if (h3 === '時段') return '第 3 欄已經是「時段」，不需要處理。';
  if (h3 !== '學員姓名') {
    throw new Error('第 3 欄是「' + h3 + '」，不是預期的「學員姓名」。' +
                    '欄位可能被動過，請人工確認後再處理，程式不會自己猜。');
  }
  sheet.insertColumnBefore(3);
  sheet.getRange(1, 3).setValue('時段');
  const rows = Math.max(0, sheet.getLastRow() - 1);
  ensureColumns_(sheet);
  return '已插入「時段」欄（第 3 欄）。既有資料列：' + rows +
         (rows ? ' 筆 —— 這些列的「時段」是空白，請人工補上。' : ' 筆。');
}

/**
 * 把剛寫入那一列的電話欄改成純文字並重寫一次。
 *
 * appendRow 走的是「使用者輸入」那套解析：'0912345678' 會被當成數字存成
 * 912345678，開頭的 0 就不見了 —— 之後照 Sheet 打電話會少一碼，
 * 保險名冊也會抄到錯號碼。所以寫完立刻把這幾格設成純文字格式再寫回去。
 * 2026-11-18 由 11/18 那筆真實報名（934020456）發現。
 */
function writePhonesAsText_(sheet, row, clean) {
  [
    [COL.EMG_PHONE + 1, clean.emgPhone],
    [COL.PAYER_PHONE + 1, clean.payerPhone]
  ].forEach(function (c) {
    sheet.getRange(row, c[0]).setNumberFormat('@').setValue(String(c[1]));
  });
}

/**
 * 取得報名分頁。找不到時丟出「講得出原因」的錯誤，
 * 而不是讓後續程式碰到 null 之後噴 Cannot read properties of null。
 */
function getSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  const sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    const names = ss.getSheets().map(s => '「' + s.getName() + '」').join('、');
    throw new Error('找不到分頁「' + CONFIG.SHEET_NAME + '」。這個試算表現有的分頁是：' + names +
                    '。請把報名分頁改名為「' + CONFIG.SHEET_NAME + '」（前後不能有空白），' +
                    '或改掉 CONFIG.SHEET_NAME。');
  }
  return sheet;
}

/**
 * 設定自我檢查。部署完、改完 Sheet 之後手動執行這個，
 * 比送一筆測試報名安全（不會寫資料、不會寄信）。
 */
function checkSetup() {
  const out = [];
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    out.push('✅ SHEET_ID 可開啟：' + ss.getName());
    const sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
    if (!sheet) {
      out.push('❌ 找不到分頁「' + CONFIG.SHEET_NAME + '」');
      out.push('   現有分頁：' + ss.getSheets().map(s => s.getName()).join('、'));
    } else {
      out.push('✅ 分頁「' + CONFIG.SHEET_NAME + '」存在');
      // 欄位不足就先補齊再檢查，否則剛部署完跑這支一定看到紅字「欄數不符」。
      // ensureColumns_() 只在最右邊加欄、不動既有欄位；標題被改過會丟錯。
      const colsBefore = sheet.getLastColumn();
      try {
        ensureColumns_(sheet);
        if (sheet.getLastColumn() > colsBefore) {
          out.push('🛠 已自動補上缺少的 ' + (sheet.getLastColumn() - colsBefore) +
                   ' 欄（加在最右邊，既有資料未動）');
        }
      } catch (colErr) {
        out.push('❌ ' + colErr.message);
      }
      const lastCol = sheet.getLastColumn();
      const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
      out.push((headers.length === EXPECTED_HEADERS.length ? '✅' : '❌') +
               ' 標題列欄數 ' + headers.length + '（應為 ' + EXPECTED_HEADERS.length + '）');
      EXPECTED_HEADERS.forEach(function (h, i) {
        const actual = String(headers[i] == null ? '' : headers[i]).trim();
        if (actual !== h) {
          out.push('   ⚠️ 第 ' + (i + 1) + ' 欄應為「' + h + '」，實際是「' + (actual || '(空白)') + '」');
        }
      });
      out.push('   目前資料筆數：' + Math.max(0, sheet.getLastRow() - 1));
    }
  } catch (e) {
    out.push('❌ ' + e.message);
  }
  out.push(paymentIsPlaceholder() ? '⚠️ 收款資訊仍是測試值，繳費通知會被擋下'
                                  : '✅ 收款資訊已設定，繳費通知可正常寄出');
  const msg = out.join('\n');
  Logger.log(msg);
  return msg;
}

/**
 * 確認信裡的 LINE 家長社群段落。
 * LINE_GROUP_URL 還是佔位字串時回傳空字串，整段不會出現在信裡，
 * 避免家長收到「請點選以下連結：YOUR_LINE_GROUP_URL_HERE」。
 */
function lineSection() {
  const url = String(CONFIG.LINE_GROUP_URL || '').trim();
  if (!url || url.indexOf('http') !== 0) return '';
  return '\n\n── 加入家長社群 ──\n' +
         '請加入本營隊的 LINE 家長社群，開班通知、行前提醒與每日花絮都會在這裡發布：\n' +
         url + '\n' +
         '※ 此連結僅提供給已報名的家長，請勿轉發給無關人士。' + '\n';
}

/**
 * 新報名通知（寄給我們自己，不是家長）。
 * 主旨開頭固定帶【足球】，兩個營隊的通知在收件匣裡不會混淆。
 * 這封信寄失敗絕不能影響報名結果，呼叫端一律包在 try/catch 內。
 */
function notifyOwner_(data, clean, status, seq, occ) {
  const subject = '【足球】新報名　' + status + ' 第 ' + seq + ' 位　' +
                  safeText(clean.studentName, 20);
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/' + CONFIG.SHEET_ID + '/edit';
  const ref = String(clean.referrer || '—');
  const dash = function (v) { var s = safeText(v, 40); return s ? s : '—'; };
  // 兩個營隊刻意共用同一組欄位與順序，收件匣裡兩封信長得一模一樣；
  // 該營隊沒有的欄位一律填「—」，不要整行省略，否則行數會對不齊。
  const body =
    CONFIG.CAMP_NAME + '\n' +
    '─────────────────\n' +
    '狀態：' + status + '（該時段第 ' + seq + ' 位，每時段上限 ' + CONFIG.CAPACITY + '）\n' +
    '梯次：' + dash(data.session) + '\n' +
    '時段：' + dash(clean.slot) + '\n' +
    (occ ? '正取佔用｜上午 ' + occ.amOcc + '／' + CONFIG.CAPACITY +
           '　下午 ' + occ.pmOcc + '／' + CONFIG.CAPACITY +
           '　（開班門檻 ' + CONFIG.MIN_OPEN + '／時段：上午 ' +
           (occ.amOcc >= CONFIG.MIN_OPEN ? '已達' : '差 ' + (CONFIG.MIN_OPEN - occ.amOcc)) +
           '、下午 ' +
           (occ.pmOcc >= CONFIG.MIN_OPEN ? '已達' : '差 ' + (CONFIG.MIN_OPEN - occ.pmOcc)) + '）\n'
         : '') +
    '─────────────────\n' +
    '學員：' + safeText(clean.studentName, 20) +
      '（' + dash(clean.gender) + '，' + dash(clean.age) + ' 歲）\n' +
    '年級：' + dash(clean.grade) + '\n' +
    '衣服尺寸：' + dash(clean.shirtSize) + '\n' +
    '健康狀況：' + dash(clean.health) +
      (String(clean.health).trim() === '有特殊狀況'
        ? '　⚠️ ' + safeText(clean.healthDetail, 200) : '') + '\n' +
    '─────────────────\n' +
    '收信信箱：' + safeText(clean.email, 254) + '\n' +
    '緊急聯絡人：' + dash(clean.emgName) + '（' + dash(clean.emgPhone) + '）\n' +
    '繳款人：' + dash(clean.payerName) + '（' + dash(clean.payerPhone) + '）\n' +
    '─────────────────\n' +
    '優惠身份：' + dash(clean.discount) + '\n' +
    (clean.partnerCell && clean.partnerCell !== '—'
      ? '特約：' + clean.partnerCell +
        (clean.empEmail !== '—' ? '｜信箱 ' + safeText(clean.empEmailCell, 254) : '') +
        (clean.empName !== '—' ? '｜姓名 ' + safeText(clean.empName, 20) : '') +
        (clean.empId !== '—' ? '｜識別號 ' + safeText(clean.empId, 30) : '') +
        '　← 需人工核對\n'
      : '') +
    '推薦人：' + safeText(ref, 20) + (ref !== '—' ? '　← 需人工核對是否也已報名' : '') + '\n' +
    '午餐：' + dash(clean.lunch) +
      (String(clean.diet).indexOf('有') === 0 ? '　⚠️ ' + safeText(clean.diet, 200) : '') + '\n' +
    '團報成員：' + dash(clean.groupMembers) + '\n' +
    '備註：' + dash(clean.notes) + '\n' +
    '─────────────────\n' +
    '報名名單：' + sheetUrl;
  MailApp.sendEmail({
    to: CONFIG.REPLY_EMAIL,
    subject: subject,
    body: body,
    name: '清華大學足球冬令營 報名系統'
  });
}

/** 給 Sheet 儲存格用：前置單引號讓 Sheets 視為純文字，防公式注入 */
function safeCell(v, maxLen) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (maxLen && s.length > maxLen) s = s.slice(0, maxLen);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}
/** 給 email 內文用：拿掉換行與控制字元，限長，防信件標頭注入 */
function safeText(v, maxLen) {
  var s = String(v == null ? '' : v).replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim();
  return (maxLen && s.length > maxLen) ? s.slice(0, maxLen) : s;
}
function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse({ status: 'error', message: '系統忙碌中，請稍後再送出一次' });
  }
  const t0 = Date.now();
  try {
    const data = JSON.parse(e.postData.contents);
    // ── 防濫用 1：honeypot（機器人會填、真人看不到）──
    if (data.contact_pref_2 && String(data.contact_pref_2).trim() !== '') {
      return jsonResponse({ status: 'ok', waitlist: false });
    }
    const cache = CacheService.getScriptCache();

    // ── 防濫用 2：全域流量上限 ──
    // Web App 必須開放「所有人」才能收報名，網址又寫在公開的前端裡，
    // 等於任何人都能對這個端點灌資料。這裡擋的是「有人寫腳本狂送」，
    // 讓 Sheet 不會在幾秒內被塞進幾千筆假資料、把真報名淹掉。
    const minuteKey = 'g_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMddHHmm');
    const inThisMinute = Number(cache.get(minuteKey) || 0);
    if (inThisMinute >= CONFIG.MAX_SUBMITS_PER_MINUTE) {
      Logger.log('全域流量上限觸發：本分鐘已達 ' + inThisMinute + ' 筆');
      return jsonResponse({ status: 'error',
        message: '系統忙碌中，請稍候一分鐘再送出一次。若持續失敗，請直接來信 ' + CONFIG.REPLY_EMAIL });
    }

    // ── 防濫用 3：重複送出保護 ──
    // key = 信箱＋學員姓名＋梯次；記錄時機在寫入成功之後，失敗的送出不佔冷卻時間。
    const rateKey = 'rl_' + [
      String(data.email || '').toLowerCase().trim(),
      String(data.studentName || '').trim(),
      String(data.session || '').trim()
    ].join('|');
    if (cache.get(rateKey)) {
      return jsonResponse({ status: 'error',
        message: '這筆報名剛剛已經送出成功了，請稍候幾分鐘再試，或直接來信確認報名狀態。' });
    }
    // ---- 基本驗證 ----
    const required = ['session', 'slot', 'studentName', 'gender', 'age', 'grade', 'email',
                      'emgName', 'emgPhone', 'payerName', 'payerPhone', 'payerEmail',
                      'discount', 'lunch', 'diet', 'shirtSize', 'healthStatus', 'photoConsent'];
    for (const key of required) {
      if (!data[key] || String(data[key]).trim() === '') {
        return jsonResponse({ status: 'error', message: '缺少必填欄位：' + key });
      }
    }
    if (String(data.healthStatus).trim() === '有特殊狀況' &&
        (!data.healthDetail || String(data.healthDetail).trim() === '')) {
      return jsonResponse({ status: 'error', message: '請填寫健康狀況說明' });
    }
    if (!data.medicalConsent) {
      return jsonResponse({ status: 'error', message: '請勾選緊急醫療授權' });
    }
    if (!data.guardianConsent) {
      return jsonResponse({ status: 'error', message: '請勾選法定代理人聲明' });
    }
    // ---- 時段白名單驗證（前端擋得住一般使用者，直接打 API 的要後端自己擋）----
    if (VALID_SLOTS.indexOf(String(data.slot).trim()) < 0) {
      return jsonResponse({ status: 'error', message: '報名時段資料有誤，請重新選擇後送出' });
    }
    // ---- 信箱格式驗證（前端驗證對直接打 API 無效，後端必須自己驗）----
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
    if (!EMAIL_RE.test(String(data.email).trim())) {
      return jsonResponse({ status: 'error', message: '信箱格式有誤，請確認後再送出' });
    }
    if (!EMAIL_RE.test(String(data.payerEmail).trim())) {
      return jsonResponse({ status: 'error', message: '繳款人信箱格式有誤，請確認後再送出' });
    }
    // ---- 電話格式驗證 ----
    const PHONE_RE = /^0\d{1,3}-?\d{6,8}$/;
    if (!PHONE_RE.test(String(data.emgPhone).trim())) {
      return jsonResponse({ status: 'error', message: '緊急聯絡人電話格式有誤，請確認後再送出' });
    }
    if (!PHONE_RE.test(String(data.payerPhone).trim())) {
      return jsonResponse({ status: 'error', message: '繳款人電話格式有誤，請確認後再送出' });
    }
    // ---- 特約企業優惠驗證（前端擋得住一般使用者，直接打 API 的要後端自己擋）----
    if (String(data.discount || '').trim() === '特約企業員工') {
      if (!/^P\d{2,3}$/.test(String(data.partner || '').trim())) {
        return jsonResponse({ status: 'error', message: '請選擇特約公司' });
      }
      const anyVerify = ['empId', 'empName', 'empEmail'].some(function (k) {
        const v = String(data[k] || '').trim();
        return v !== '' && v !== '—';
      });
      if (!anyVerify) {
        return jsonResponse({ status: 'error', message: '特約企業優惠需要核對員工身分，請至少填寫一項' });
      }
      const em = String(data.empEmail || '').trim();
      if (em && em !== '—' && !EMAIL_RE.test(em)) {
        return jsonResponse({ status: 'error', message: '公司信箱格式有誤，請確認後再送出' });
      }
    }
    // ---- 淨化（比對與寫入都用這組值）----
    const clean = {
      session:      safeCell(data.session, 40),
      slot:         safeCell(data.slot, 40),
      studentName:  safeCell(data.studentName, 20),
      gender:       safeCell(data.gender, 20),
      age:          safeCell(data.age, 20),
      grade:        safeCell(data.grade, 20),
      email:        safeCell(data.email, 254),
      emgName:      safeCell(data.emgName, 20),
      emgPhone:     safeCell(data.emgPhone, 15),
      payerName:    safeCell(data.payerName, 20),
      payerPhone:   safeCell(data.payerPhone, 15),
      payerEmail:   safeCell(data.payerEmail, 254),
      discount:     safeCell(data.discount, 20),
      // 推薦人為選填。空值一律寫「—」，calcAmount 以此判定不適用推薦優惠。
      referrer:     safeCell(data.referrer, 20) || '—',
      // 半天班不提供代訂午餐。前端已經隱藏選項，這裡再固定一次，
      // 直接打 API 的人就算送「代訂午餐」也不會被收 500 元（calcAmount 看的是這一格）。
      // 綜合班例外：整天都在校區、中午由教練照管，所以照全天班處理（combo 值也走白名單，
      // 不能讓人隨便送一個字串就繞過半天班的午餐規則）。
      lunch:        (isHalfDay_(data.slot) && !isCombo_(data.combo))
                      ? '不適用（半天）'
                      : safeCell(data.lunch, 30),
      diet:         safeCell(data.diet, 200) || '無',
      groupMembers: safeCell(data.groupMembers, 200) || '—',
      shirtSize:    safeCell(data.shirtSize, 20),
      notes:        safeCell(data.notes, 200) || '—',
      photoConsent: safeCell(data.photoConsent, 10),
      health:       safeCell(data.healthStatus, 20),
      healthDetail: safeCell(data.healthDetail, 200) || '—',
      medical:      data.medicalConsent ? '同意' : '',
      guardian:     data.guardianConsent ? '同意' : '',
      // 特約合作企業。後端刻意不存公司對照表（多一家公司才不用重新部署）：
      // partner 是前端 PARTNERS 的編號，partnerName 只當顯示字串用。
      partner:      safeCell(data.partner, 10) || '—',
      partnerName:  safeCell(data.partnerName, 40) || '—',
      empId:        safeCell(data.empId, 30) || '—',
      empName:      safeCell(data.empName, 20) || '—',
      empEmail:     safeCell(data.empEmail, 254) || '—'
    };
    // 特約公司欄：「名稱（編號）」。編號才是對得回去的那個值，名稱只是給人看的
    clean.partnerCell = clean.partner === '—'
      ? '—'
      : clean.partnerName + '（' + clean.partner + '）';
    // 網域不符由前端判定（公司網域表在前端），這裡只負責把警示標進 Sheet
    clean.empEmailCell = (clean.empEmail !== '—' && data.partnerDomainOk === false)
      ? clean.empEmail + '　⚠️網域不符'
      : clean.empEmail;
    const sheet = getSheet_();
    ensureColumns_(sheet);   // 欄位不足自動補在最右邊，否則 appendRow 會因欄數不符整筆失敗
    const rows = sheet.getDataRange().getValues();
    const tRead = Date.now();
    // ---- 重複報名檢查（用淨化後的值比對）----
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][COL.EMAIL]).trim() === clean.email &&
          String(rows[i][COL.STUDENT]).trim() === clean.studentName &&
          String(rows[i][COL.SESSION]).trim() === clean.session) {
        return jsonResponse({ status: 'error', message: '此學員已使用相同信箱報名過' });
      }
    }
    // ---- 報名關閉時間檢查：1/25 開課，前一天截止 ----
    const CAMP_START = new Date('2027-01-25T00:00:00+08:00');
    // 關閉點 = 開課日前一天 23:59:59（開課日零時的前一秒）。
    // 注意：不可寫成 -24h，那會變成 1/24 00:00:00，等於整個 1/24 都不能報名。
    const CLOSE_TIME = new Date(CAMP_START.getTime() - 1000);
    const now = new Date();
    if (now > CLOSE_TIME) {
      return jsonResponse({ status: 'error', message: '很抱歉，本梯次報名已截止。如有候補需求請直接來信 stayyoung985@gmail.com' });
    }
    // ---- 判斷正取或候補（以時段為單位，全天班佔用上午＋下午）----
    const counts = countSlots_(rows, clean.session);
    const isWaitlist = isWaitlisted_(clean.slot, counts);
    const status = isWaitlist ? '候補' : '正取';
    const seq = seqInSlot_(clean.slot, counts);
    // ---- 寫入 Sheet（順序 = 欄位標題順序，共 33 欄）----
    sheet.appendRow([
      new Date(),
      clean.session, clean.slot, clean.studentName, clean.gender, clean.age, clean.grade,
      clean.email, clean.emgName, clean.emgPhone,
      clean.payerName, clean.payerPhone, clean.payerEmail,
      clean.discount, clean.referrer, clean.lunch, clean.diet,
      status,
      clean.groupMembers, clean.shirtSize, clean.notes, clean.photoConsent,
      clean.health, clean.healthDetail, clean.medical, clean.guardian,
      '', '', '',  // 繳費通知、行前通知、系統訊息（留空，由後續流程填入）
      clean.partnerCell, clean.empId, clean.empName, clean.empEmailCell
    ]);
    // Sheets 會吃掉電話開頭的 0，寫完立刻把那幾格改成純文字再寫回去
    writePhonesAsText_(sheet, sheet.getLastRow(), clean);
    const tWrite = Date.now();
    // ---- 寫入成功，此時才記錄冷卻與流量計數 ----
    cache.put(rateKey, '1', 600);
    cache.put(minuteKey, String(inThisMinute + 1), 120);
    // ---- 寄信：失敗不得讓家長看到「送出失敗」（資料已經寫進去了）----
    try {
      // 傳 clean 的午餐值進去：半天班被後端改成「不適用（半天）」，信裡不能還寫代訂
      const mailData = Object.assign({}, data, { slot: clean.slot, lunch: clean.lunch });
      if (isWaitlist) { sendWaitlistEmail(mailData); } else { sendConfirmEmail(mailData); }
    } catch (mailErr) {
      sheet.getRange(sheet.getLastRow(), SYSMSG_COL)
           .setValue('寄信失敗：' + safeCell(mailErr.message, 200));
    }
    const tParentMail = Date.now();
    // ---- 通知自己有新報名（失敗不影響報名，也不寫進系統訊息欄）----
    try {
      notifyOwner_(data, clean, status, seq, counts);
    } catch (notifyErr) {
      Logger.log('新報名通知寄送失敗：' + notifyErr);
    }
    // 效能量測：在 Apps Script 的「執行記錄」可看到每段耗時，用來判斷慢在哪
    Logger.log('doPost 耗時 ms｜讀 Sheet ' + (tRead - t0) +
               '、寫入 ' + (tWrite - tRead) +
               '、家長信 ' + (tParentMail - tWrite) +
               '、通知信 ' + (Date.now() - tParentMail) +
               '、總計 ' + (Date.now() - t0));
    return jsonResponse({ status: 'ok', waitlist: isWaitlist });
  } catch (err) {
    // 內部錯誤不原樣回給家長（可能含 Sheet 結構等資訊）；細節記進執行記錄供排查
    Logger.log('doPost 失敗：' + (err && err.stack ? err.stack : err));
    return jsonResponse({ status: 'error',
      message: '系統忙線或發生問題，請稍後再試一次，或直接來信 ' + CONFIG.REPLY_EMAIL + ' 由我們協助報名。' });
  } finally {
    lock.releaseLock();
  }
}
/** 報名確認信（正取） */
function sendConfirmEmail(data) {
  const subject = `【${CONFIG.CAMP_NAME}】報名確認信`;
  const body =
`您好：
已收到 ${safeText(data.studentName,20)} 的報名資料，報名登記完成！
── 報名資訊 ──
營隊：${CONFIG.CAMP_NAME}
梯次：${safeText(data.session,40)}
時段：${safeText(data.slot,40)}
時間：${slotScheduleText_(data.slot)}
學員：${safeText(data.studentName,20)}（${safeText(data.grade,20)}，${safeText(data.gender,20)}，${safeText(data.age,20)} 歲）
緊急聯絡人：${safeText(data.emgName,20)}（${safeText(data.emgPhone,15)}）
優惠身份：${safeText(data.discount,20)}${data.partnerName && data.partnerName !== '—' ? '（' + safeText(data.partnerName,40) + '）' : ''}
午餐：${safeText(data.lunch,30)}
飲食禁忌：${safeText(data.diet,200)}\n衣服尺寸：${safeText(data.shirtSize,20)}${String(data.healthStatus).trim() === '有特殊狀況' ? '\n健康狀況：' + safeText(data.healthDetail,200) : ''}${data.notes && data.notes !== '—' ? '\n備註：' + safeText(data.notes,200) : ''}
── 接下來的流程 ──
1. 報名人數達開班標準並確認開班後，我們會寄送「繳費通知」至繳款人信箱
2. 完成繳費後即確認錄取
3. 開課前會再寄送行前通知信
開班確認前不會收取任何費用，請安心等候通知。
若有任何問題，歡迎直接回覆本信。${lineSection()}
清華大學足球冬令營
${CONFIG.REPLY_EMAIL}`;
  MailApp.sendEmail({
    to: data.email,
    subject: subject,
    body: body,
    replyTo: CONFIG.REPLY_EMAIL,
    name: '清華大學足球冬令營'
  });
}
/** 候補通知信（該時段額滿後） */
function sendWaitlistEmail(data) {
  const subject = `【${CONFIG.CAMP_NAME}】候補登記通知`;
  const body =
`您好：
感謝您為 ${safeText(data.studentName,20)} 報名 ${CONFIG.CAMP_NAME}（${safeText(data.session,40)}・${slotShortName_(data.slot)}）。
目前該時段正取名額已滿，您的報名已列入「候補名單」。
若有名額釋出，我們將立即以 email 通知您，屆時再依信中說明完成報名程序即可。
候補期間不會收取任何費用。
※ 其他時段可能仍有名額。若您的時間允許調整，歡迎回覆本信告知，
　 我們可協助改到還有空位的時段。
若有任何問題，歡迎直接回覆本信。
清華大學足球冬令營
${CONFIG.REPLY_EMAIL}`;
  MailApp.sendEmail({
    to: data.email,
    subject: subject,
    body: body,
    replyTo: CONFIG.REPLY_EMAIL,
    name: '清華大學足球冬令營'
  });
}
/** 統一 JSON 回應 */
function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
/**
 * doGet 保留給之後的後台（?admin）使用
 * 細節等後台設計討論時再實作
 */
// ══════════════════════════════════════════
// 版本指紋（2026-11-16 新增）
//
// 為什麼要這個：doGet 原本三站都回一樣的 'API alive'，所以「線上跑的是哪一版」
// 從外面完全驗不出來。清大羽球因此從 8/29 一路跑第 13 版到 11/16 23:15，
// 綁著舊 Sheet 與舊 LINE 群組，靠 3 筆真實報名掉進舊表才暴露。
//
// 改版 SOP：改完程式 → 把 SCRIPT_VERSION 改成當天日期 → 部署新版本。
// 之後用瀏覽器打 /exec（GET）就能一眼看出：哪一版、幾欄、綁哪張 Sheet、LINE 連結對不對。
//
// 指紋是 SHA-256 的前 8 碼，不可逆 → 不會洩漏 Sheet ID 或 LINE 邀請連結本身。
// doGet 是公開端點（誰可以存取＝所有人），所以這裡只放不敏感的值。
// ══════════════════════════════════════════
const SCRIPT_VERSION = '2026-11-26';

/** 取字串的 SHA-256 前 8 碼（16 進位）。空值或仍是佔位字串回 'unset' */
function fingerprint_(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || s.indexOf('YOUR_') === 0) return 'unset';
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  let hex = '';
  for (let i = 0; i < 4; i++) {
    hex += ('0' + (bytes[i] & 0xFF).toString(16)).slice(-2);
  }
  return hex;
}

function doGet(e) {
  const out = {
    status: 'ok',
    message: 'API alive',
    camp: CONFIG.CAMP_NAME,
    version: SCRIPT_VERSION,
    cols: EXPECTED_HEADERS.length,
    sheetFp: fingerprint_(CONFIG.SHEET_ID),
    lineFp: fingerprint_(CONFIG.LINE_GROUP_URL),
    paymentLocked: paymentIsPlaceholder(),
    // 定價是公開資訊（官網上就寫著），放這裡是為了讓「線上跑的是哪一版價格」驗得出來
    price: CONFIG.PRICE.FULL.BASE + '/' + CONFIG.PRICE.AM.BASE + '/' + CONFIG.PRICE.PM.BASE
  };
  return jsonResponse(out);
}

// ══════════════════════════════════════════
// 候補遞補通知（有人取消、釋出名額時手動執行）
//
// 候補信向家長承諾「若有名額釋出，我們將立即以 email 通知您」。這支就是那封。
// 用法：① 先把該列「狀態」從「候補」改成「正取」 ② sendPromotionNotice('張小明')
// 刻意要求先改狀態再寄：寄信與名額是兩件事，先改狀態才不會寄完發現名額又被搶走。
// 重跑保護：寄過會在「系統訊息」留註記。
// ══════════════════════════════════════════
function sendPromotionNotice(studentName) {
  if (!studentName) throw new Error('請傳入學員姓名，例如 sendPromotionNotice("張小明")');
  const sheet = getSheet_();
  const rows  = sheet.getDataRange().getValues();
  const MARK  = '遞補通知已寄';
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[COL.STUDENT]).trim() !== String(studentName).trim()) continue;
    const status = String(r[COL.STATUS]).trim();
    if (status !== '正取') {
      return '⏸ ' + studentName + ' 目前狀態是「' + (status || '(空白)') + '」。\n' +
             '請先把「狀態」欄改成「正取」再執行，這樣才不會通知完名額又被佔走。';
    }
    const sysmsg = String(r[SYSMSG_COL - 1] || '');
    if (sysmsg.indexOf(MARK) >= 0) {
      return '⏸ ' + studentName + ' 的遞補通知先前已寄過，這次不重寄。';
    }
    const to = String(r[COL.EMAIL] || '').trim();
    if (!to) return '❌ 找到 ' + studentName + '，但「收信信箱」是空的。';
    const body =
'您好：\n' +
'\n' +
safeText(r[COL.STUDENT], 20) + ' 的候補已遞補成功，正式取得名額。\n' +
'\n' +
'── 報名資訊 ──\n' +
'營隊：' + CONFIG.CAMP_NAME + '\n' +
'日期：' + CONFIG.CAMP_DATE + '\n' +
'狀態：正取（由候補遞補）\n' +
'\n' +
'── 接下來的流程 ──\n' +
'1. 報名人數已達開班標準，確認開班後我們會寄送「繳費通知」至繳款人信箱\n' +
'2. 完成繳費後即確認錄取\n' +
'3. 開課前會再寄送行前通知信\n' +
'\n' +
'您報名時填寫的資料我們都留著，不需要重新填表。\n' +
'若這段時間已經另有安排、不再需要這個名額，請回覆本信告知，\n' +
'我們會把名額讓給下一位候補的孩子。' + lineSection() + '\n' +
'清華大學足球冬令營\n' +
CONFIG.REPLY_EMAIL;
    MailApp.sendEmail({
      to: to,
      subject: '【' + CONFIG.CAMP_NAME + '】候補遞補成功通知',
      body: body,
      replyTo: CONFIG.REPLY_EMAIL,
      name: '清華大學足球冬令營'
    });
    sheet.getRange(i + 1, SYSMSG_COL).setValue(
      (sysmsg ? sysmsg + '；' : '') + MARK + ' ' +
      Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm'));
    return '✅ 遞補通知已寄給 ' + to + '（' + studentName + '）';
  }
  return '❌ 找不到學員「' + studentName + '」。請確認姓名與 Sheet 上完全一致。';
}

// ══════════════════════════════════════════
// 每日自動備份
//
// 安裝方式（擇一）：
//   A. 【建議】在上方函式下拉選單選 installDailyBackupTrigger 按執行，一次就裝好。
//   B. 手動：左側「觸發條件」→ 新增 → dailyBackup／時間驅動／日計時器／23:00–00:00
// ══════════════════════════════════════════

/**
 * 一鍵安裝每日備份觸發條件（每天 23:00–00:00 之間跑一次 dailyBackup）。
 * 會先刪掉既有的 dailyBackup 觸發條件，重複執行不會裝出兩個。
 */
function installDailyBackupTrigger() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyBackup') { ScriptApp.deleteTrigger(t); removed++; }
  });
  ScriptApp.newTrigger('dailyBackup').timeBased().atHour(23).everyDays(1).create();
  var msg = '已安裝每日備份觸發條件（每天 23:00–00:00）' +
            (removed ? '，並清掉 ' + removed + ' 個舊的。' : '。');
  Logger.log(msg);
  return msg;
}

/** 檢查目前裝了哪些觸發條件（隨時可安全執行） */
function listTriggers() {
  var lines = ScriptApp.getProjectTriggers().map(function (t) {
    return t.getHandlerFunction() + '（' + t.getEventType() + '）';
  });
  var msg = lines.length ? '目前的觸發條件：\n' + lines.join('\n') : '目前沒有任何觸發條件。';
  Logger.log(msg);
  return msg;
}

/** 備份資料夾名稱。必須與另外兩站分開，否則各站的 slice(14) 會互刪對方的備份 */
const BACKUP_FOLDER_NAME = 'StayYoung 報名備份';

/** 取得備份資料夾；新建時直接設成私有 */
function getBackupFolder_() {
  const it = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  const folder = DriveApp.createFolder(BACKUP_FOLDER_NAME);
  folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  return folder;
}

function dailyBackup() {
  const folder = getBackupFolder_();
  const src = DriveApp.getFileById(CONFIG.SHEET_ID);
  const stamp = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd');
  const copy = src.makeCopy('【備份】清大足球冬令營報名_' + stamp, folder);

  // ⚠️ 備份副本會繼承來源 Sheet 的共用設定。來源如果曾經開過「知道連結的人可查看」，
  //    副本就會跟著開，等於把整份報名個資多複製一份到外面看得到的地方。
  //    這裡每次都明確壓成私有，不倚賴繼承。
  copy.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);

  const files = folder.getFiles();
  const list = [];
  while (files.hasNext()) list.push(files.next());
  list.sort((a, b) => b.getDateCreated() - a.getDateCreated());
  list.slice(14).forEach(f => f.setTrashed(true));
  return copy.getId();
}

// ══════════════════════════════════════════
// 個資保護：權限稽核與保留期限
//
// 這一區的函式都可以隨時手動執行。
// checkPrivacy() 唯讀，不動任何東西；
// lockDownSharing() 會改共用設定；
// purgeOldData() 會刪資料，預設是試算模式。
// ══════════════════════════════════════════

/** 把 Drive 的共用設定翻成看得懂的字，並判斷是否安全 */
function describeSharing_(file) {
  var access, perm;
  try {
    access = String(file.getSharingAccess());
    perm = String(file.getSharingPermission());
  } catch (e) {
    return { safe: false, text: '讀不到共用設定：' + e.message };
  }
  // PRIVATE 以外都代表「不用被邀請也可能看得到」，對報名個資來說一律視為不安全
  var safe = (access === 'PRIVATE');
  return { safe: safe, access: access, permission: perm, text: access + ' / ' + perm };
}

/**
 * 個資保護稽核。唯讀，不寫不刪不寄信，隨時可以跑。
 *
 * 檢查三件事：
 * 1. 報名 Sheet 有沒有被設成「知道連結的人可以看」
 * 2. 每日備份的副本有沒有跟著外流
 * 3. 除了你自己以外，還有誰有存取權
 */
function checkPrivacy() {
  const out = ['── 個資保護稽核 ──'];

  // 1. 報名 Sheet
  try {
    const sheetFile = DriveApp.getFileById(CONFIG.SHEET_ID);
    const s = describeSharing_(sheetFile);
    out.push((s.safe ? '✅' : '🔴') + ' 報名 Sheet 共用狀態：' + s.text);
    if (!s.safe) {
      out.push('   ⚠️ 任何拿到連結的人都可能看到全部報名個資。請執行 lockDownSharing() 收緊。');
    }
    const editors = sheetFile.getEditors().map(function (u) { return u.getEmail(); });
    const viewers = sheetFile.getViewers().map(function (u) { return u.getEmail(); });
    out.push('   個別授權：編輯者 ' + editors.length + ' 人' +
             (editors.length ? '（' + editors.join('、') + '）' : '') +
             '、檢視者 ' + viewers.length + ' 人' +
             (viewers.length ? '（' + viewers.join('、') + '）' : ''));
    out.push('   ※ 這些是被個別邀請的帳號，確認每一個都是現在還需要看資料的人。');
  } catch (e) {
    out.push('🔴 無法讀取報名 Sheet：' + e.message);
  }

  // 2. 備份資料夾與副本
  try {
    const it = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
    if (!it.hasNext()) {
      out.push('⚠️ 找不到備份資料夾「' + BACKUP_FOLDER_NAME + '」——每日備份可能還沒跑過。');
    } else {
      const folder = it.next();
      const f = describeSharing_(folder);
      out.push((f.safe ? '✅' : '🔴') + ' 備份資料夾共用狀態：' + f.text);
      const files = folder.getFiles();
      let total = 0, bad = 0;
      const badNames = [];
      while (files.hasNext()) {
        const file = files.next();
        total++;
        const d = describeSharing_(file);
        if (!d.safe) { bad++; if (badNames.length < 5) badNames.push(file.getName()); }
      }
      out.push((bad === 0 ? '✅' : '🔴') + ' 備份副本 ' + total + ' 份，其中 ' + bad + ' 份是對外可見的' +
               (badNames.length ? '（例如：' + badNames.join('、') + '）' : ''));
      if (bad > 0) out.push('   ⚠️ 執行 lockDownSharing() 會把它們全部壓成私有。');
    }
  } catch (e) {
    out.push('🔴 無法檢查備份：' + e.message);
  }

  // 3. 保留期限
  try {
    const sheet = getSheet_();
    const n = Math.max(0, sheet.getLastRow() - 1);
    const purgeAt = new Date(CONFIG.DATA_PURGE_AFTER);
    const days = Math.ceil((purgeAt - new Date()) / 86400000);
    out.push('ℹ️ 目前保有 ' + n + ' 筆報名個資；依報名表的告知，應於 ' +
             Utilities.formatDate(purgeAt, 'Asia/Taipei', 'yyyy/MM/dd') + ' 前刪除（' +
             (days >= 0 ? '還有 ' + days + ' 天' : '已逾期 ' + (-days) + ' 天') + '）。');
    if (days < 0) out.push('   🔴 已超過告知的保留期限，請執行 purgeOldData(true) 刪除。');
  } catch (e) {
    out.push('⚠️ 無法統計筆數：' + e.message);
  }

  // 4. 提醒無法從程式端檢查的部分
  out.push('');
  out.push('以下無法用程式檢查，請自行確認：');
  out.push('  · Apps Script 部署的「誰可以存取」必須是「所有人」，報名才收得到。');
  out.push('    這是必要的，但它只開放「送出報名」，本後端沒有任何讀取個資的對外端點。');
  out.push('  · 招生狀況查詢（action:progress）只回各時段人數，不含任何個資。');

  const msg = out.join('\n');
  Logger.log(msg);
  return msg;
}

/**
 * 一鍵收緊共用設定：報名 Sheet、備份資料夾、所有備份副本一律改成「只有我」。
 *
 * 不會動「個別邀請」的編輯者／檢視者——那是你自己加的人，要移除請到 Sheet 上手動處理，
 * 程式亂踢人會把協作者一起踢掉。
 */
function lockDownSharing() {
  const done = [];
  try {
    DriveApp.getFileById(CONFIG.SHEET_ID)
            .setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    done.push('✅ 報名 Sheet 已設為私有');
  } catch (e) {
    done.push('🔴 報名 Sheet 設定失敗：' + e.message);
  }
  try {
    const it = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
    if (!it.hasNext()) {
      done.push('⚠️ 沒有備份資料夾，略過');
    } else {
      const folder = it.next();
      folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      let n = 0;
      const files = folder.getFiles();
      while (files.hasNext()) {
        files.next().setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        n++;
      }
      done.push('✅ 備份資料夾與 ' + n + ' 份副本已設為私有');
    }
  } catch (e) {
    done.push('🔴 備份設定失敗：' + e.message);
  }
  const msg = done.join('\n');
  Logger.log(msg);
  return msg;
}

/**
 * 依報名表的個資告知刪除報名資料（活動結束後六個月內）。
 *
 * ⚠️ 這是不可逆操作，所以預設只試算不刪：
 *      purgeOldData()      → 只告訴你會刪幾筆，不動資料
 *      purgeOldData(true)  → 真的刪
 *
 * 刪除範圍：報名 Sheet 的所有資料列（不含標題）＋ 備份資料夾內所有副本。
 * 只有在超過 CONFIG.DATA_PURGE_AFTER 之後才會真的執行，避免營期中誤觸。
 */
function purgeOldData(reallyDelete) {
  const purgeAt = new Date(CONFIG.DATA_PURGE_AFTER);
  const now = new Date();
  const sheet = getSheet_();
  const rows = Math.max(0, sheet.getLastRow() - 1);

  let backupCount = 0;
  const it = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  const folder = it.hasNext() ? it.next() : null;
  if (folder) {
    const files = folder.getFiles();
    while (files.hasNext()) { files.next(); backupCount++; }
  }

  const header = '保留期限：' + Utilities.formatDate(purgeAt, 'Asia/Taipei', 'yyyy/MM/dd') +
                 '\n報名資料 ' + rows + ' 筆、備份副本 ' + backupCount + ' 份';

  if (now < purgeAt) {
    const msg = header + '\n\n⛔ 尚未到期，不執行刪除。' +
                '\n（真的要提前刪除，請先改 CONFIG.DATA_PURGE_AFTER）';
    Logger.log(msg);
    return msg;
  }
  if (!reallyDelete) {
    const msg = header + '\n\n🔍 試算模式：上述資料「會」被刪除。' +
                '\n確認無誤後，執行 purgeOldData(true) 才會真的刪。';
    Logger.log(msg);
    return msg;
  }

  if (rows > 0) sheet.deleteRows(2, rows);
  if (folder) {
    const files = folder.getFiles();
    while (files.hasNext()) files.next().setTrashed(true);
  }
  const msg = header + '\n\n🗑 已刪除：報名資料 ' + rows + ' 筆、備份副本 ' + backupCount + ' 份。' +
              '\n（Drive 的檔案在垃圾桶內仍可救回，確定不需要請一併清空垃圾桶。）';
  Logger.log(msg);
  return msg;
}

// ══════════════════════════════════════════
// 取消開班通知（未達開班門檻時手動執行）
//
// 用法：sendCancelNotice('上午班（09:00–12:00）')
//       只通知該時段的報名者；不傳參數會擋下來，避免誤發給全部人。
// ══════════════════════════════════════════

// ══════════════════════════════════════════
// 繳費通知信
// NOTICE_COL / SYSMSG_COL 定義於檔案上方
// ══════════════════════════════════════════

/** 收款資訊是否還是測試值 */
function paymentIsPlaceholder() {
  const p = CONFIG.PAYMENT;
  return [p.BANK, p.ACCOUNT_NAME, p.ACCOUNT_NO]
    .some(v => String(v).indexOf('（測試）') === 0);
}

/**
 * 依時段、報名時間、優惠身份與推薦人計算應轉帳金額。
 *
 * ⚠️ 午餐費「不」併入轉帳總額：本營隊金流走學校、學校依總額抽成，
 *    併進去會連午餐費一起被抽。午餐一律開課第一天現金交給教練，
 *    與 signup.html／index.html FAQ 的說法一致。羽球營的金流不經學校，作法不同。
 *
 * ⚠️ 推薦人「不自動查證」，只看欄位有沒有填。足球營的繳費單是手動寄送，
 *    寄之前人工核對推薦人是否真的也報名了；若查證不成立，直接把 Sheet 上
 *    該格清成「—」再重跑，金額就會回到未折扣的價格。
 */
function calcAmount(row) {
  const slot = String(row[COL.SLOT] || '').trim();
  const price = priceForSlot_(slot);
  const regTime = row[COL.TIME];
  const early = (regTime instanceof Date) &&
                regTime <= new Date(CONFIG.EARLY_BIRD_DEADLINE);
  const d = String(row[COL.DISCOUNT] || '');
  const hasStatus = early || d === '團報' || d === '清大教職員' || d === '特約企業員工';
  const ref = String(row[COL.REFERRER] || '').trim();
  const hasReferrer = ref !== '' && ref !== '—';

  const steps = (hasStatus ? 1 : 0) + (hasReferrer ? 1 : 0);
  const base = price.BASE - steps * price.STEP;

  const breakdown = [];
  if (hasStatus) {
    breakdown.push((early ? '早鳥優惠' : '優惠身份（' + d + '）') +
                   '　−NT$ ' + price.STEP);
  }
  if (hasReferrer) {
    breakdown.push('推薦人優惠（' + ref + '）　−NT$ ' + price.STEP);
  }

  // 半天班沒有代訂午餐（後端寫入時已固定成「不適用（半天）」），這裡自然就是 0
  const mealCash = String(row[COL.LUNCH] || '').indexOf('代訂') >= 0 ? 500 : 0;
  return { listPrice: price.BASE, base: base, mealCash: mealCash, total: base,
           hasReferrer: hasReferrer, referrer: ref, breakdown: breakdown,
           slotLabel: slotShortName_(slot),
           label: breakdown.length ? '已套用優惠' : '一般報名價' };
}

/** 組繳費通知信內容 */
function buildPaymentBody(studentName, session, slot, amt) {
  const p = CONFIG.PAYMENT;
  const due = new Date();
  due.setDate(due.getDate() + p.DEADLINE_DAYS);
  const dueStr = Utilities.formatDate(due, 'Asia/Taipei', 'yyyy/MM/dd');
  return `您好：

${CONFIG.CAMP_NAME} 已達開班標準，確定開班！
以下是 ${studentName} 的繳費資訊，敬請於期限內完成轉帳。

── 費用明細 ──
梯次：${session}
時段：${slot}
原價：NT$ ${amt.listPrice}（${amt.slotLabel}）
${amt.breakdown.length ? amt.breakdown.map(x => '　' + x).join('\n') + '\n' : ''}應轉帳總額：NT$ ${amt.total}
${amt.mealCash ? '\n※ 您另有選擇代訂午餐 NT$ ' + amt.mealCash + '（五天）。\n　 午餐費「不含」在上方轉帳金額內，請於開課第一天直接交給教練。\n' : ''}
── 轉帳資訊 ──
銀行：${p.BANK}
戶名：${p.ACCOUNT_NAME}
帳號：${p.ACCOUNT_NO}
繳費期限：${dueStr}（收到通知後 ${p.DEADLINE_DAYS} 天內）

── 完成轉帳後 ──
請直接回覆本信，告知「轉帳帳號末五碼」與「轉帳日期」，
我們核帳後會回覆確認，即完成報名程序。

如需延長繳費期限或有任何問題，請直接回覆本信與我們聯繫。

清華大學足球冬令營
${CONFIG.REPLY_EMAIL}`;
}

/**
 * 預覽：只寄一封範例信給自己，不讀 Sheet、不動任何資料。
 * 隨時可以安全執行。
 */
function previewPaymentNotice() {
  const amt = { listPrice: CONFIG.PRICE.FULL.BASE, base: 6500, mealCash: 500, total: 6500,
                hasReferrer: true, referrer: '陳小美（範例）',
                breakdown: ['早鳥優惠　−NT$ 500', '推薦人優惠（陳小美（範例））　−NT$ 500'],
                slotLabel: '全天班', label: '已套用優惠' };
  const body = buildPaymentBody('王小華（範例）', '第一梯 2027/1/25–1/29', SLOT_FULL, amt);
  MailApp.sendEmail({
    to: CONFIG.REPLY_EMAIL,
    subject: `【預覽】${CONFIG.CAMP_NAME} 繳費通知信`,
    body: (paymentIsPlaceholder()
            ? '⚠️ 目前收款資訊仍是測試值，正式寄送會被擋下。\n\n───────────\n\n'
            : '✅ 收款資訊已設定，正式寄送不會被擋。\n\n───────────\n\n') + body,
    replyTo: CONFIG.REPLY_EMAIL,
    name: '清華大學足球冬令營'
  });
  return '預覽信已寄至 ' + CONFIG.REPLY_EMAIL;
}

/**
 * 正式寄送：挑出「正取」且尚未寄過繳費通知的人，寄信並回填時間。
 * 收款資訊仍是測試值時會直接中止，不會寄給任何家長。
 */
function sendPaymentNotice() {
  if (paymentIsPlaceholder()) {
    throw new Error('收款資訊仍是測試值，已中止。請先把 CONFIG.PAYMENT 換成真實資料，' +
                    '或改用 previewPaymentNotice() 預覽。');
  }
  const sheet = getSheet_();
  const rows = sheet.getDataRange().getValues();
  let sent = 0, skipped = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[COL.STATUS]).trim() !== '正取') { skipped++; continue; }
    if (String(r[NOTICE_COL - 1] || '').trim() !== '') { skipped++; continue; }
    const payerEmail = String(r[COL.PAYER_EMAIL] || '').trim();
    if (!payerEmail) { skipped++; continue; }
    const amt = calcAmount(r);
    const body = buildPaymentBody(r[COL.STUDENT], r[COL.SESSION], r[COL.SLOT], amt);
    const opts = {
      to: payerEmail,
      subject: `【${CONFIG.CAMP_NAME}】確定開班・繳費通知`,
      body: body,
      replyTo: CONFIG.REPLY_EMAIL,
      name: '清華大學足球冬令營'
    };
    const notifyEmail = String(r[COL.EMAIL] || '').trim();
    if (notifyEmail && notifyEmail !== payerEmail) opts.bcc = notifyEmail;
    MailApp.sendEmail(opts);
    sheet.getRange(i + 1, NOTICE_COL)
         .setValue(Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm'));
    sent++;
  }
  return '已寄送 ' + sent + ' 封，略過 ' + skipped + ' 筆。';
}

// ══════════════════════════════════════════
// 行前通知信（開課前 3 天手動執行，不設自動觸發）
//
//   previewPreCampNotice()  只寄一封預覽給自己，不寫 Sheet，永遠安全
//   sendPreCampNotice()     寄給「正取」且「行前通知」欄為空者，回填時間戳
//
// ⚠️ 本營隊的錢由學校收，系統不知道誰繳了，所以寄送對象就是「正取」。
//    寄之前請自行對照學校的繳費名單；要排除某個人，先把那一列的狀態改掉。
// ══════════════════════════════════════════

/**
 * 報到位置的補充說明（例如「請從側門進入，沿指標走到體健大樓」）。
 * 留空字串時，信裡整行省略 —— 不要留「待填」之類的字樣寄出去。
 */
const PRECAMP_ENTRY_NOTE = '';

/** 行前信的 LINE 區塊。沿用 lineSection() 的判斷：沒填真值就整段省略。 */
function preCampLineSection_() {
  const url = String(CONFIG.LINE_GROUP_URL || '').trim();
  if (!url || url.indexOf('http') !== 0) return '';
  return '\n■ 家長 LINE 群組\n' +
         '每天課後會分享訓練重點與照片，還沒加入請點：\n' + url + '\n';
}

/**
 * 組行前通知信內容。純粹吃一列資料，不碰 Sheet、不寄信，方便單獨驗證。
 * 回傳 { subject, body }
 */
function buildPreCampMail(row) {
  const student = safeText(row[COL.STUDENT], 20);
  const payer   = safeText(row[COL.PAYER_NAME], 20) || '家長';
  const slot    = String(row[COL.SLOT] || '').trim();
  const lunch   = String(row[COL.LUNCH] || '');
  const ordered = lunch.indexOf('代訂') >= 0;

  const entryNote = String(PRECAMP_ENTRY_NOTE || '').trim();

  const body =
payer + ' 您好：\n' +
'\n' +
student + ' 的清大足球冬令營（' + slotShortName_(slot) + '）即將開始，以下是開營前需要知道的事。\n' +
'\n' +
'■ 日期與時間\n' +
'2027/1/25（一）– 1/29（五），共五天\n' +
'您的時段：' + slotScheduleText_(slot) + '\n' +
'報到時間：' + (slot === SLOT_PM ? '13:45 起' : '08:30 起') + '\n' +
'延長時段（提早送達／延後接回）由教練在場看顧，不另收費。\n' +
'\n' +
'■ 集合地點\n' +
'清華大學南大校區 操場司令台（新竹市東區南大路 521 號）\n' +
(entryNote ? entryNote + '\n' : '') +
'遇雨照常上課，雨天備案預計在體健大樓五樓，教練會於前一天晚上告知，以實際情況為主。\n' +
'\n' +
'■ 請幫孩子準備\n' +
'・好活動的運動服（寒流請加外套，可穿脫）\n' +
'・室內運動鞋\n' +
'・護脛（請自備）\n' +
'・水壺\n' +
'足球與訓練器材由營隊準備。\n' +
'\n' +
'■ 第一天請記得\n' +
(ordered ? '・請將五天午餐費 500 元現金交給教練\n' : '') +
'・營隊紀念衣於第一天發放\n' +
'・孩子如果有身體狀況或過敏，跟報名時填的不同，請報到時直接告訴教練\n' +
preCampLineSection_() +
'\n' +
(slot === SLOT_PM ? '・下午班每天有點心與實戰賽，不需準備午餐\n' : '') +
(slot === SLOT_AM ? '・上午班 12:00 結束，請自行安排午餐\n' : '') +
'\n' +
'■ 停課與請假\n' +
'颱風、天災依新竹市政府停班停課公告辦理。\n' +
'臨時請假請在當天 08:30 前告知。\n' +
'\n' +
'如有任何問題，請直接回信，或用 LINE 官方帳號聯繫我們：\n' +
CONFIG.LINE_OA_URL + '\n' +
'期待在球場見到 ' + student + '！\n' +
'\n' +
'清華大學體育室｜清華大學足球冬令營';

  return { subject: '【清大足球冬令營】行前通知｜1/25（一）開營，請先看這封', body: body };
}

/** 預覽：拿第一位「正取」的資料組信，只寄給自己。不寫 Sheet。 */
function previewPreCampNotice() {
  const rows = getSheet_().getDataRange().getValues();
  let sample = null;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][COL.STATUS]).trim() === '正取') { sample = rows[i]; break; }
  }
  if (!sample) throw new Error('目前沒有狀態為「正取」的報名，無法產生預覽。');
  const mail = buildPreCampMail(sample);
  const to = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({
    to: to,
    subject: '【預覽】' + mail.subject,
    body: '這是預覽，只寄給你自己，Sheet 沒有被寫入任何資料。\n' +
          '取樣對象：' + safeText(sample[COL.STUDENT], 20) + '\n' +
          '───────────\n\n' + mail.body,
    replyTo: CONFIG.REPLY_EMAIL,
    name: '清華大學足球冬令營'
  });
  return '預覽信已寄至 ' + to;
}

/** 正式寄送：挑「正取」且尚未寄過行前通知的人，寄到收信信箱並回填時間戳。重跑不重寄。 */
function sendPreCampNotice() {
  const sheet = getSheet_();
  const rows = sheet.getDataRange().getValues();
  let sent = 0, skipped = 0, failed = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[COL.STATUS]).trim() !== '正取') { skipped++; continue; }
    if (String(r[PRECAMP_COL - 1] || '').trim() !== '') { skipped++; continue; }
    const to = String(r[COL.EMAIL] || '').trim();
    if (!to) { skipped++; continue; }
    const mail = buildPreCampMail(r);
    try {
      MailApp.sendEmail({
        to: to,
        subject: mail.subject,
        body: mail.body,
        replyTo: CONFIG.REPLY_EMAIL,
        name: '清華大學足球冬令營'
      });
    } catch (err) {
      // 寄失敗就不回填，下次重跑會再試一次
      Logger.log('行前通知寄送失敗（第 ' + (i + 1) + ' 列）：' + err);
      failed++;
      continue;
    }
    sheet.getRange(i + 1, PRECAMP_COL)
         .setValue(Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm'));
    sent++;
  }
  const msg = '行前通知：已寄 ' + sent + ' 封，略過 ' + skipped + ' 筆' +
              (failed ? '，失敗 ' + failed + ' 筆（詳見執行記錄，未回填，重跑會再試）' : '') + '。';
  Logger.log(msg);
  return msg;
}

// ══════════════════════════════════════════
// 取消開班通知（未達開班門檻時手動執行）
// 用法：函式下拉選 sendCancelNotice，先在下面改好梯次名稱再執行
// ══════════════════════════════════════════
function sendCancelNotice(sessionName) {
  if (!sessionName) throw new Error('請傳入梯次名稱，例如 sendCancelNotice("第一梯 2027/1/25–1/29")');
  const sheet = getSheet_();
  const rows = sheet.getDataRange().getValues();
  let sent = 0;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][COL.SESSION]).trim() !== String(sessionName).trim()) continue;
    if (String(rows[i][COL.STATUS]).trim() === '已取消通知') continue;
    MailApp.sendEmail({
      to: rows[i][COL.EMAIL],
      subject: '【' + CONFIG.CAMP_NAME + '】' + sessionName + ' 未達開班人數通知',
      body:
'您好：\n\n' +
'感謝您為 ' + rows[i][COL.STUDENT] + ' 報名 ' + CONFIG.CAMP_NAME + '（' + sessionName + '）。\n\n' +
'很遺憾，本梯次報名人數未達開班標準（' + CONFIG.MIN_OPEN + ' 人／時段），' +
'經評估後將不予開班，在此向您致上最深的歉意。\n\n' +
'由於本營隊採「確認開班後才收費」的方式，您並未被收取任何費用，無需辦理退費手續。\n\n' +
'若後續有加開梯次或其他營隊資訊，我們會第一時間通知您。\n' +
'造成您的不便，我們深感抱歉。\n\n' +
'清華大學足球冬令營\n' + CONFIG.REPLY_EMAIL,
      replyTo: CONFIG.REPLY_EMAIL,
      name: '清華大學足球冬令營'
    });
    sheet.getRange(i + 1, COL.STATUS + 1).setValue('已取消通知');
    sent++;
  }
  return sent + ' 封已寄出';
}
