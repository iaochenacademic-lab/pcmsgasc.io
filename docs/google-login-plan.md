# 學校 Google 帳號登入與訪客頁：調研與計畫

建立：2026-11-28。狀態：**計畫，尚未實作**。

## 已確認的決定（2026-11-28）

| 項目 | 決定 |
|---|---|
| 登入方式 | 在 Worker 內自行實作「使用 Google 登入」（不用 Cloudflare Access，見 §1） |
| 學校網域 | `g.puiching.edu.mo`（使用者 2026-11-28 更正，先前記為 g.prechain.edu.mo） |
| 電郵格式 | 學號去掉開頭 `s`，前 7 碼與最後 1 碼以 `-` 分隔：`s12345678` → `1234567-8@g.puiching.edu.mo`；以字母結尾者同理（`s1234567x` → `1234567-x@…`），一律存小寫 |
| 聯絡方式 | 第一版訪客頁不放，管理員之後可在「公開頁面」設定補上 |
| 學校 IT | 先自行做可行性實測，學生帳號能登入就不需聯絡 IT；不能才聯絡 |
| 管理員 | 保留 `admin` 獨立帳號的密碼登入（它不是任何人的 Google 帳號） |
| 訪客頁 | 先放社團活動與日常動態；之後考慮公開上課日程，讓有興趣的人來旁聽 |

## 1. 為何不用 Cloudflare Access

Cloudflare Access 可在整個網站前加 Google 登入，但免費方案上限 50 名使用者，社員 68 + 管理員已超出，超出要付費，違反「只用免費方案」。自行實作則免費、無人數上限，且沿用現有 Session、Cookie、角色與撤銷機制。

## 2. Google 端的限制

1. **未滿 18 歲學生可能被擋。** Workspace for Education 預設把未滿 18 歲使用者擋在「未設定的第三方應用程式」之外，學生只看到「要求存取」。是否受影響取決於學校的設定，所以先實測（§4 第 0 階段）。若被擋，學校 IT 需把本站的 OAuth 用戶端設為信任，或開啟「允許未滿 18 歲使用者登入只要求基本個人資料的應用程式」。
2. **OAuth 用戶端用個人 Google 帳號建立（使用者類型「外部」）。** 只要求 `openid email` 基本範圍，不需 Google 正式審核，但要把發布狀態設為「正式版」；停在「測試中」會有測試人數上限、7 天授權過期與警告畫面。
3. **以 ID token 的 `hd` 判斷學校網域，不能只看 email 結尾**；帳號以 `sub`（永久 ID）綁定，email 可能變更。

## 3. 登入流程設計

伺服器端授權碼流程 + PKCE，不載入 Google 前端 JS，現有嚴格 CSP 不用放寬。

```
GET /api/auth/google/start
  設 5 分鐘加密暫存 Cookie（state、nonce、PKCE verifier）
  302 → Google（scope=openid email, hd=g.puiching.edu.mo, prompt=select_account）
GET /api/auth/google/callback?code&state
  1. 比對 state，清除暫存 Cookie（防重放）
  2. client secret + verifier 換 token
  3. 以 Google JWKS 驗 ID token：iss、aud、exp、nonce
  4. 要求 email_verified = true 且 hd = g.puiching.edu.mo
  5. 名單比對（§5）→ 經該帳號的 Account Durable Object 建 Session
  6. 成功 302 → /；不在名單 302 → /?notice=not-member（顯示訪客頁）
```

- 沿用 `__Host-club_session`（Secure、HttpOnly、SameSite=Lax）；Google 回呼是頂層 GET，Lax Cookie 正常。
- 設定：`GOOGLE_CLIENT_ID`、`ALLOWED_HD` 為一般變數；`GOOGLE_CLIENT_SECRET` 以 `wrangler secret put` 私人輸入。
- 不記錄 token、授權碼、email；錯誤訊息不透露是哪項檢查失敗。
- Google 登入不涉及密碼，「首次登入強制改密」對 Google 登入者不適用。

## 4. 分階段計畫

### 第 0 階段：可行性實測（先做，不動正式資料）— 2026-11-28 已完成

**結果**：學校帳號可直接登入，`hd` = `g.puiching.edu.mo`，電郵已驗證且符合 `1234567-8@` 格式，不需聯絡學校 IT。個人 Gmail 在 Google 選帳號頁即無法使用（`hd` 參數僅為提示，伺服器端仍須檢查 `hd` 宣告）。OAuth 用戶端沿用此次建立者；正式登入時在用戶端新增主站回呼網址，並把品牌頁首頁／隱私政策改指主站，之後刪除探針。

目的：確認學校學生帳號能否不經 IT 直接登入。

1. **使用者**用自己的個人 Google 帳號在 Google Cloud Console 建立專案、設定 OAuth 同意畫面（外部、僅 `openid email`、發布為正式版）、建立「網頁應用程式」用戶端，重新導向 URI 填探針網址。client secret 由使用者私人輸入 `wrangler secret put`，不貼到對話。
2. 部署一個**獨立的探針 Worker**（例如 `pcmsgasc-google-probe`），只做 §3 的跳轉與驗證，結果頁只顯示：是否成功、`hd` 是否等於學校網域、`email_verified`、`hd` 的實際值、電郵是否符合 `1234567-8@` 格式（供第 2、3 階段設定）。不綁定 D1、不寫任何資料、不建立 Session。
3. 實測對象：
   - 一名**未滿 18 歲**學生的學校帳號（關鍵）
   - 一名成年或教職員學校帳號（若有）
   - 一個個人 Gmail（應被判定為非學校帳號）
4. 判斷：
   - 學生能登入 → 不需聯絡 IT，進入第 2 階段。
   - 出現「要求存取」或被封鎖 → 截圖給學校 IT，請其信任本站 client ID（附上 client ID 與用途說明）；IT 處理後重測。
5. 實測後刪除探針 Worker。

### 第 1 階段：訪客頁（不依賴 Google，可與第 0 階段並行）

**誰看到**：未登入者，以及用 Google 登入但不在社員名單的學校帳號（頂部提示「此帳號不在社員名單中，如為社員請聯絡管理員」）。
**網址**：`/` 未登入時顯示訪客頁，右上「社員登入」；登入後照舊進總覽。

| 區塊 | 內容 | 資料 |
|---|---|---|
| 學會簡介 | 名稱、標誌、一段簡介（可先留預設文字，之後再補） | `site_settings`（key/value） |
| 社團活動 | 管理員勾選公開的講座、參訪、觀賽、比賽：標題、類型、日期、地點、說明 | `events` 新增 `public INTEGER NOT NULL DEFAULT 0`，**預設不公開** |
| 日常動態 | 管理員發佈的短文（標題、內容、日期），如課堂花絮、活動回顧 | 新表 `posts`（`status` 草稿／公開／下架） |
| 聯絡方式 | 選填 | `site_settings` |

**絕不公開**：排行榜（僅社內成員可見）、社員姓名與學號、出勤、請假、積分、參與名單、簽到碼。日常動態由管理員撰寫，發佈前自行避免寫入社員個資。

**實作要點**

- `GET /api/public/overview` 不需登入，只回白名單欄位，`Cache-Control: public, max-age=300` 節省免費額度。
- 管理員新增「公開頁面」管理：編輯簡介／聯絡、發佈與下架動態、活動列表加「在訪客頁顯示」開關，所有變更寫入 `club_audit`。
- 純文字內容，前端以文字節點呈現，不插入 HTML。
- 先寫測試：未登入只能讀公開欄位、未公開活動不外洩、非管理員不能改公開內容。

**圖片（暫緩）**：日常動態第一版只有文字。圖片需物件儲存，R2 有免費額度（10 GB），但首次建立 bucket 是否要求綁定付款方式說法不一，屆時在控制台確認，需綁卡則由使用者決定。另外照片含未成年學生的臉，公開前需取得同意。

### 第 2 階段：社員電郵名單

- migration 0006：`members` 新增 `email TEXT`、`google_sub TEXT`，各加唯一索引（`ALTER TABLE ADD COLUMN`，不需重建表）。
- `account_audit.action` 的 CHECK 加入 `google_link`、`google_unlink`：依 0005 的方式「備份 → 刪除 → 原名重建 → 插回」並跑 `PRAGMA foreign_key_check`。
- 依上表電郵格式為現有 68 名學生批次填入學校電郵（admin 不填）；匯入前以 `^s[0-9]{7}[0-9a-z]$` 檢查學號，不符者列出筆數由管理員手動處理。新增社員時，表單依學號自動帶出電郵，可手改；成員管理頁新增「學校電郵」欄與「解除 Google 綁定」。

> 2026-11-28：第 2、3 階段已在本機完成並通過測試，尚未部署；實作細節見 PROJECT_STATUS.md。與原計畫的差異：學校網域改為程式常數 `SCHOOL_DOMAIN`（不另設 `ALLOWED_HD`）；學生首次綁定 Google 即自動停用其密碼登入，不必等第 4 階段全體切換。

### 第 3 階段：正式 Google 登入

**名單比對規則**

1. 以 `google_sub` 找啟用中的社員 → 找到即登入。
2. 找不到時，以已驗證且 `hd` 正確的 email 找 `google_sub IS NULL` 的啟用社員 → 原子寫入 `google_sub`，記 `google_link` 審計。
3. 都找不到、帳號停用、或 email 已綁定別的 `sub` → 不建 Session，回訪客頁。
4. `admin` 帳號不接受 Google 綁定，只能密碼登入。

**先寫測試**（AGENTS.md：認證變更先寫測試）：錯誤 `hd`、缺 `hd`（個人 Gmail）、`email_verified=false`、不在名單、停用帳號、state／nonce 不符、暫存 Cookie 重放、`sub` 綁定衝突、兩個請求同時首次綁定、admin 拒絕綁定。

登入頁改為「使用學校 Google 帳號登入」為主，密碼登入收在「管理員登入」連結下。

### 第 4 階段：上線與切換

1. 本機 Worker 驗證 → 依序 test、typecheck、lint、build、worker:check → 遠端 migration → 部署。
2. 先請 3–5 名社員試用 Google 登入。
3. 全員可用後，關閉學生密碼登入（保留 admin）。這同時消除「初始密碼可由學號推得」的風險。
4. 更新 OPERATIONS.md、PROJECT_STATUS.md。

### 第 5 階段（之後）：公開上課日程與旁聽

- 課次加 `public` 開關，訪客頁顯示公開課次的日期、時間、主題、地點，不顯示出勤或簽到資訊。
- 「我想旁聽」：最簡單是只列聯絡方式；若要站內登記，會收集訪客個資（姓名、聯絡方式），需另行評估保存期限與誰可查看，屆時再決定。

## 5. 順序總覽

```
第 0 階段 可行性實測 ─┐
第 1 階段 訪客頁 ──────┤（兩者並行）
                      ├→ 第 2 階段 電郵名單 → 第 3 階段 Google 登入 → 第 4 階段 上線切換
                      └→（若實測被擋）聯絡學校 IT 後重測
第 5 階段 公開日程與旁聽：訪客頁穩定後再做
```

## 6. 需要使用者動手的部分

- 第 0 階段：建立 Google Cloud 專案與 OAuth 用戶端；私人輸入 client secret；找一名學生帳號實測。
- 若被擋：聯絡學校 IT。
- 訪客頁：之後補上簡介文字與第一批日常動態（可先用預設文字上線）。

## 7. 待確認

1. ID token 的 `hd` 實際值：Google 回傳的是帳號所屬 Workspace 組織的網域，若學校的主網域不是 `g.puiching.edu.mo`，`hd` 可能不同。第 0 階段實測時記下實際值，`ALLOWED_HD` 以實測結果為準，電郵名單仍用上表格式。

## 參考資料

- [Manage access to unconfigured third-party apps for users designated as under 18](https://support.google.com/a/answer/13288950)
- [Third-party app access enhancements for Google Workspace Edu](https://workspaceupdates.googleblog.com/2023/08/third-party-app-access-enhancements-for-google-workspace-edu.html)
- [Google OpenID Connect reference](https://developers.google.com/identity/openid-connect/reference)
- [Verify the Google ID token on your server side](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- [Manage App Audience](https://support.google.com/cloud/answer/15549945)
- [OAuth production readiness overview](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
- [Cloudflare Zero Trust plans](https://www.cloudflare.com/plans/sase-zero-trust.md)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/platform/pricing/)
