# 清華大學足球冬令營 2027 — 報名網站

https://nthu-football.stayyounglab.com ｜ 隸屬 [Stay Young](https://stayyounglab.com)（[主站 repo](https://github.com/Ryan1109-d/stay-young-home)）

與羽球營（badminton-camp）為**完全獨立**的專案：獨立 repo、獨立 Apps Script、獨立 Google Sheet。

## 檔案結構

| 檔案 | 用途 |
|---|---|
| `index.html` | 首頁（介紹／課程／教練／收費＋退費／FAQ／場地） |
| `signup.html` | 報名頁（7 張分段卡片式表單 + GAS 串接，`GAS_URL` 在檔案內）。時段卡的 `value` 必須與 `gas-backend.js` 的 `SLOT_AM`／`SLOT_PM`／`SLOT_FULL` 逐字相同；`SLOT_PRICE` 要與 `CONFIG.PRICE` 逐項一致 |
| `gas-backend.js` | Apps Script 後端原始碼（納入版控供稽核用，實際執行的是 Apps Script 上那份） |
| `images/` | Hero、場地、教練照 |
| `robots.txt`、`sitemap.xml` | SEO |
| `CNAME` | GitHub Pages 自訂網域，**請勿刪除** |

## 營隊事實

| 項目 | 內容 |
|---|---|
| 日期 | 2027/1/25（一）– 1/29（五），單梯 |
| 時段 | **三種**（2026-11-20 起）：上午班 09:00–12:00／下午班 14:00–17:00／全天班 09:00–17:00（12:00–14:00 午休）。報名時選一種，寫在 Sheet 第 3 欄 |
| 彈性接送 | 上午班可 08:00 送達、下午班可 18:00 接回、全天班兩頭都適用（首屏、特色卡、FAQ 皆有說明）|
| 對象 | 國小 3–6 年級（報名表年級選項含「其他」） |
| 地點 | 清華大學南大校區 體健大樓五樓室內＋室外操場 |
| 價格 | 依時段（`CONFIG.PRICE`）。原價／單一優惠／兩種疊加：<br>全天 **$8,500 / $8,000 / $7,500**（每道折 $500）<br>上午 **$4,250 / $4,000 / $3,750**（每道折 $250）<br>下午 **$4,500 / $4,250 / $4,000**（每道折 $250，含點心與實戰賽所以比上午多 $250）<br>⚠️ **全天價一定要低於上午＋下午合計**（8,500 < 8,750），改價時務必維持 |
| 優惠身份 | 早鳥（**11/22** 前）／團報 5 人／清大教職員／特約合作企業員工，**擇一適用，彼此不可疊加** |
| 推薦人優惠 | 報名表填推薦人姓名，**可與優惠身份疊加**。繳費單上直接折抵 |
| 名額 | **每個時段**正取 25 人（`CONFIG.CAPACITY`）。全天班同時佔用上午與下午各 1 位；任一要佔的時段滿了就改列候補 |
| 開班門檻 | 12 人（`CONFIG.MIN_OPEN`）。**任一時段的佔用數（全天＋該半天）達 12 即可開該時段**。未達門檻不寄繳費通知、不收任何費用 |
| 半天班的午餐 | **不提供代訂**。前端隱藏午餐區塊，後端把午餐欄固定寫成「不適用（半天）」，直接打 API 也不會被收 500 元 |
| 報名截止 | 2027/1/10（日） |
| 繳費方式 | **由學校端寄送繳費通知與收款**，不使用本系統的 `sendPaymentNotice()`。`ACCOUNT_NAME` 刻意維持「（測試）」開頭讓防呆永遠成立，避免誤觸把個人帳戶寄給家長 |
| 聯絡 | stayyoung985@gmail.com ／ LINE 官方帳號 https://lin.ee/74XmVvJ |

**退費**：開課 15 天前全額｜前 6–14 天 90%｜前 5 天內 70%｜開課後不退。

**午餐費 500 元不併入轉帳金額** —— 開課第一天直接交給教練，繳費通知信會另起一行說明。

## 後端部署（Google Apps Script）

1. Google Sheet 建立分頁 `報名名單`，第一列填**這 33 欄**，順序不能動（程式按位置寫入）。
   完整標題列可直接複製 `../_Apps Script 貼上用/清大足球冬令營_Sheet標題列.txt`（已用 Tab 分隔，貼一次就滿一列）：

   ```
   報名時間 | 梯次 | 時段 | 學員姓名 | 性別 | 年齡 | 年級 | 收信信箱 | 緊急聯絡人 | 緊急聯絡人電話 |
   繳款人姓名 | 繳款人電話 | 繳款人信箱 | 優惠身份 | 推薦人 | 午餐 | 飲食禁忌 | 狀態 | 團報成員 | 衣服尺寸 |
   備註 | 照片同意 | 健康狀況 | 健康說明 | 緊急醫療授權 | 法定代理人聲明 | 繳費通知 | 行前通知 | 系統訊息 |
   特約公司 | 員工識別號 | 員工姓名 | 公司信箱
   ```

   > 🔴 **2026-11-20：第 3 欄「時段」是插在中間的，`ensureColumns_()` 不會幫你補**
   > （它只在最右邊加欄）。**先插欄、再部署**：在 Sheet 第 3 欄插入一欄、標題填「時段」。
   > 順序反了的話每一筆報名都會整筆失敗（丟明確錯誤，不會把資料寫錯位）。
   > 不想手動插就在部署後執行一次 `migrateAddSlotColumn()`，它只在第 3 欄剛好是
   > 「學員姓名」時才動手，重跑是安全的。
   >
   > ⚠️ 第 14 欄「推薦人」是 2026-08-17 新增、最後四欄特約企業是 2026-11-18 新增的。
   > 若 Sheet 已有報名資料，中間插欄一律用「插入 1 欄」而不是直接改標題。

2. 擴充功能 → Apps Script → 貼上 `gas-backend.js`
3. 填 `CONFIG.SHEET_ID`（repo 內是 `YOUR_SHEET_ID_HERE` 佔位字串，真值只填在 Apps Script）
4. 部署為網頁應用程式（執行身分：我；存取權：所有人），複製 Web App URL 填進 `signup.html` 的 `GAS_URL`
5. 函式下拉選 `installDailyBackupTrigger` → 執行，裝每日 23:00–00:00 備份。重複執行不會裝出兩個；`listTriggers` 可隨時查看

> ⚠️ **重貼原始碼前先複製 Apps Script 上現有的 `SHEET_ID` 與 `LINE_GROUP_URL`**。repo 這份兩者都是佔位字串。
> `PAYMENT.ACCOUNT_NAME` 不需要填 —— 本營隊繳費走學校端。

## 主要函式

| 函式 | 作用 |
|---|---|
| `doPost` | 接收報名，寫入 Sheet、判定正取／候補、寄確認信 |
| `sendConfirmEmail` / `sendWaitlistEmail` | 報名確認信／候補通知信 |
| `notifyOwner_` | 每筆新報名寄一封通知到 stayyoung985，主旨帶【足球】以免與羽球混淆。寄失敗不影響報名 |
| `calcAmount` / `buildPaymentBody` | 依**時段**、報名時間、優惠身份與推薦人算金額、組繳費通知內容。**推薦人不自動查證**，只看欄位有沒有填；查證不成立時把 Sheet 該格清成「—」再重跑即可 |
| `countSlots_` / `isWaitlisted_` / `seqInSlot_` | 依時段算正取佔用數、判定候補。全天班同時佔上午與下午 |
| `priceForSlot_` / `slotShortName_` / `slotScheduleText_` / `isHalfDay_` | 時段 → 價目表／短名稱／信裡的時間字串／是否半天 |
| `migrateAddSlotColumn` | **一次性**：在第 3 欄插入「時段」欄。只在第 3 欄是「學員姓名」時動手，重跑安全 |
| `previewPaymentNotice` | **預覽**繳費通知（不寄出），上線前先跑這個 |
| `sendPaymentNotice` | 寄繳費通知 |
| `sendCancelNotice` | 取消通知 |
| `paymentIsPlaceholder` | 戶名還是佔位字串時擋住所有繳費通知 |
| `installDailyBackupTrigger` / `listTriggers` / `dailyBackup` | 每日備份（只留最近 14 份） |

## 安全機制

`safeCell`（Sheet 公式注入防護，`=` 開頭前置單引號）｜`safeText`（信件標頭注入防護）｜`LockService` 併發鎖｜honeypot 欄位｜重複報名檢查｜名額計數只算「正取」｜寄信失敗改寫入「系統訊息」欄，不回傳錯誤給前端｜錯誤訊息不原樣外洩

## 待處理

| 位置 | 內容 |
|---|---|
| Apps Script | repo 內的 `gas-backend.js` 已改為**三時段定價 ＋ 時段名額**（2026-11-20），但**尚未貼回 Apps Script**。在貼上並部署之前，線上仍是舊版（單一全天價、26 欄名額邏輯）。部署前請先在 Sheet 插入「時段」欄，貼完跑 `checkSetup()` 確認 33 欄通過 |
| 全站 | 未提及保險。若有投保責任險，需補上說明 |
| 花絮區 | 已移除，等真實活動照再加回 |

`images/venue-field.jpg` 是真實場地照；hero 圖為圖庫／AI 素材，**不可標示為實拍**。

**逾期未繳的候補遞補是人工作業**，程式不會自動處理。

## 部署

GitHub Pages（`master` / root）。push 後約 1–3 分鐘生效，用 curl 輪詢驗證。修改前先 `git pull`。

---

## 個資保護

報名資料含姓名、電話、信箱、緊急聯絡人與**健康狀況**（敏感個資）。防護重點：

**對外只有一個入口。** `doPost` 收報名、`doGet` 回固定字串，**沒有任何讀取報名資料的對外端點**。拿到 Web App 網址的人只能送報名，不能撈資料。日後要加後台請走 Google 帳號授權，不要做成「知道網址就能看」。

**要定期跑的函式：**

| 函式 | 作用 | 會動到資料嗎 |
|---|---|---|
| `checkPrivacy()` | 檢查 Sheet 與每日備份有沒有對外開放、還有誰有存取權 | 唯讀，安全 |
| `lockDownSharing()` | 把 Sheet、備份資料夾與所有副本壓成「只有我」 | 會改共用設定 |
| `purgeOldData()` | 依報名表告知的保留期限試算要刪什麼 | 試算，不刪 |
| `purgeOldData(true)` | 真的刪 | **不可逆** |

**備份副本是最容易漏掉的破口**——它會繼承來源 Sheet 的共用設定。`dailyBackup()` 現在每次都明確把副本壓成私有，不倚賴繼承。

**防濫用：** honeypot、全域流量上限（`MAX_SUBMITS_PER_MINUTE`）、重複送出冷卻、白名單驗證、`safeCell()` 防公式注入、`safeText()` 防信件標頭注入。

**保留期限：** `CONFIG.DATA_PURGE_AFTER` 記錄報名表承諾的刪除日期，`purgeOldData()` 未到期不執行。

**前端：** 兩頁都有 Content-Security-Policy。換字型、換圖床、換 GAS 網址時要同步更新，否則資源會被擋。
