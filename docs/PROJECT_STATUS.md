# 專案狀態

更新：2026-10-13。正式名稱：**國際議題研習學會**。

## 第一版重建

現行程式已改為 React / Vite、Cloudflare Workers、D1 與每帳號 SQLite Durable Object。舊 Next.js / Supabase 原型已依使用者授權移除，仍可從 Git commit `24a9095` 查回。AGPL 授權及原有致謝保留。

已實作：

- Local Codex 全新米白、深藍與金色設計，學生及管理員介面、手機導覽及表單。
- 預建帳號、隨機初始密碼、強制改密、bcrypt 12、登入鎖定、加密 Cookie、角色授權及 Session 撤銷；沒有自助註冊。
- 課次、每30秒 QR／數字簽到碼、出勤／請假／分享、結課及快照。
- 活動詳情、管理員登記參與、比賽分數、撤回及原因審計；沒有站內報名。
- 整數積分流水、分數修正、含同分群組的紅黃門檻、截止快照、逐人決定、封存及新期歸零。
- 歷史紀錄、管理操作查閱及不含認證秘密的私人資料匯出。
- 私人帳號匯入與中斷恢復工具；重複匯入不覆寫密碼。

## 驗證與審查

詳細結果以 [重建進度](REBUILD_PROGRESS.md) 為準。已用虛構資料在本機 workerd / D1 / Account Durable Objects 完成245次 API 驗收，包括100人實際登入與簽到。

獨立審查提出三項問題：結課與取消競態、封存快照漏掉交錯寫入分數、前端誤以即時分數阻止歷史截止結算。均已修正，審查者複核關閉；新增相應 SQLite 回歸。修正後65項測試及全套檢查通過，第一版 [GitHub PR #3](https://github.com/iaochenacademic-lab/pcmsgasc.io/pull/3) 已通過遠端 CI 並合併至 main（decb4a9）；Code Review 外掛連線失敗的限制已記錄於進度文件。

2026-10-13 部署前再驗證：Windows 沙箱執行遇到 Vitest 暫存檔 ENOENT，55項通過、2個測試檔未載入；同一份程式在一般本機環境重跑65/65通過。隨後依序執行 typecheck、lint、build、worker:check 全部通過。已重新啟動本機 Worker 並在內建瀏覽器確認測試帳號首頁。

2026-10-29 本機預覽：重新執行 `npm run build` 成功；以 `.claude/launch.json` 的 `worker-local`（`wrangler dev --local --persist-to .wrangler/acceptance`）啟動本機 Worker，內建瀏覽器以虛構 qa-admin 登入，確認總覽、成員管理、積分排行榜頁面正常顯示；主控台僅有登入前 Session 檢查的預期 401。本次未重跑 test、typecheck、lint、worker:check，亦未變更遠端資源。

2026-10-29 設計與功能評估：使用者決定記錄於 [設計與功能評估](DESIGN_REVIEW.md)，分七批實作。第 1 批視覺改版（只動前端）已完成，尚未提交：依序執行 `npm test`（7 檔 65/65 通過）、`npm run typecheck` 通過、`npm run lint` 首次回報 1 項未使用變數，修正後通過，再重跑 typecheck 通過、`npm run build` 成功、`npm run worker:check` 成功。內建瀏覽器以虛構 qa-admin、qa-000 檢查桌面版總覽、課次、排行榜及手機版登入、首頁、簽到、排行榜；手機排行榜表格寬 341px 等於容器寬度，無橫向捲動。點名彈窗的必選狀態只經型別檢查，未在瀏覽器操作。評估時曾於本機 acceptance 資料建立並取消一筆虛構課次「簽到流程測試（虛構）」。

2026-10-29 第 2 批簽到簡化（未提交）：先改寫 `tests/club.test.ts` 簽到測試，3 項新測試在舊實作下失敗；改 `worker/club-classes.ts` 後 club 測試 29/29 通過。之後依序 `npm test`（7 檔 67/67）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器實測：建立並開啟虛構課次「整堂數字碼測試（虛構）」，草稿時取碼回 409；管理員視窗只顯示 6 位數字；qa-003 在取碼 35 秒後輸入錯碼得到「簽到碼不正確」提示，輸入正確碼簽到成功（出席）；取消該課次後簽到頁顯示「目前沒有開放簽到的課堂」。手機寬度版面已檢查。`qrcode` 與 `@types/qrcode` 已移除，package.json 維持原格式。

2026-10-29 第 3 批批量登記（未提交）：先新增 4 項 `tests/club.test.ts` 測試並確認失敗，實作後 club 測試 33/33。之後依序 `npm test`（7 檔 71/71，耗時約 115 秒；慢在既有的 100 人 cost-12 bcrypt 並發登入測試約 50 秒，本批未改認證程式，新測試各 4–8ms）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器實測：在虛構課次「批量登記測試（虛構）」勾選 3 人批量登記病假與備註成功，未登記人數由 99 變 96；在虛構比賽「批量參與測試（虛構）」以搜尋加全選一次登記 8 人各 3 分，再開名單時已登記者不再出現（測試同學003 為停用帳號，不在可選名單）。兩筆測試資料隨後取消，排行榜回到全員 0 分。

第 1–3 批已提交於本機分支 `claude/design-review-batches-1-3`（3330913），尚未推送。

2026-10-29 第 4 批課次管理（未提交）：新增 migration `0003_checkin_closed.sql`，已以 `wrangler d1 migrations apply club-db --local --persist-to .wrangler/acceptance` 套用到本機驗收資料庫；遠端尚未套用，部署前須先跑遠端 migration。先新增 2 項測試並確認失敗，實作後 club 測試 35/35。之後依序 `npm test`（7 檔 73/73）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器實測：管理員首頁與課次頁提醒「有 1 節課需要處理」（10-19 國際新聞研習已過期未開啟）；總表列出全部課次與已登記人數；虛構課次「提前結束簽到測試（虛構）」提前結束簽到後，學生簽到頁不再列出、強制送出回 409「老師已結束本課簽到」，重新開放後學生可見，審計各記一筆；該課次隨後取消。同時更正 OPERATIONS.md 中第 2 批遺留的 QR／30 秒說明。第 4 批已提交（3132f60）。

2026-10-29 第 5 批請假與隱私（未提交）：新增 migration `0004_leave_requests.sql`，已套用到本機驗收資料庫，遠端尚未套用。先新增 4 項測試並確認失敗，實作後 club 測試 39/39。之後依序 `npm test`（7 檔 77/77，約 112 秒，主要耗時仍為既有 bcrypt 並發登入測試）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器實測（虛構課次「請假流程測試（虛構）」，測後取消）：qa-004 在學生頁送出病假申請；管理員總覽提示「有 1 筆請假申請待審核」，於請假管理一鍵核准，名冊記為病假；以「登記請假」替 qa-005 登記公假；qa-004 再申請事假，管理員填說明退回，學生端看到退回說明；qa-005 只看到自己的紀錄，課次資料不含他人請假理由。排行榜待定標記的隱私由單元測試驗證（本機資料目前無分數，無待定可看）。

2026-10-29 第 6 批規則設定（未提交，第 5 批亦未提交）：新增 migration `0005_cycle_rules.sql`。首版以「建新表再改名」重建 events，本機 D1 回報 internal error 並整批回滾；在暫存複本逐句重現，確認 DROP 後改名無法清除延後外鍵計數，改為「備份表 → 刪除 → 以原名建表 → 插回資料」，複本與本機驗收資料庫皆套用成功，`PRAGMA foreign_key_check` 無結果，events 3 筆、participation 9 筆保留。套用前的本機資料庫備份存於工作階段暫存目錄。先新增 3 項測試並確認失敗，實作後 club 測試 42/42。之後依序 `npm test`（7 檔 80/80）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器實測：門檻與計分頁顯示 N 與五項分值，改 N=3、出席 1 分後儲存，API 回傳一致；學生簽到須知顯示「出席 +1 分」。測試後已把設定改回 N=2、出席 0.5，並取消暫時課次「計分顯示測試（虛構）」。遠端 D1 尚未套用 0003–0005。

2026-10-29 第 7 批 CSV 匯出（未提交）：先新增 1 項測試並確認失敗（另修正測試以保留 BOM 解碼：`Response.text()` 會去除 BOM），實作後 club 測試 43/43。之後依序 `npm test`（7 檔 81/81）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器以管理員身份在頁面內請求三種 CSV：皆 200、`text/csv; charset=utf-8`、開頭為 UTF-8 BOM，分別 99、6、16 筆資料列；頁面顯示三個下載按鈕與 JSON 備份。未在內建瀏覽器實際點擊下載以免在使用者電腦存檔，也未用 Excel 實際開啟。設計評估七批至此全部完成，第 5–7 批尚未提交。

七批已提交並推送為 [PR #4](https://github.com/iaochenacademic-lab/pcmsgasc.io/pull/4)（分支 `claude/design-review-7-batches`）。

2026-11-13 學會標誌（未提交）：以使用者放在倉庫根目錄的 `logo.jpg`（1080×1080，原檔未改動、未提交）裁成圓形透明背景，輸出 `web/public/brand/logo-64.png`、`logo-128.png`、`favicon-32.png`、`apple-touch-icon.png`。新增 `Logo` 元件取代原地球線條圖示，用於桌面側欄左上角、手機頂欄、登入卡片與載入畫面，並在 index.html 加入網站圖示。內建瀏覽器確認：登入頁、手機頂欄、桌面側欄皆正常顯示並載入 128px 圖檔，/brand 與 favicon 回應 200 image/png。依序 `npm test`（7 檔 81/81）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。

2026-11-13 試用部署（使用者要求部署最新版供他人暫時試用，並選擇使用真實成員資料）：部署前於分支 `claude/design-review-7-batches`（b242de3）依序 `npm test`（7 檔 81/81）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過；`dist/` 掃描無密碼雜湊、秘密名稱、API token 或電郵。使用者完成 `wrangler login`（OAuth）。遠端操作：
- 建立 D1 `club-db`，首次建立落在 ENAM 區域，空庫即刪除並以 `--location apac` 重建，database_id `f4368b0c-17b7-4b38-baf3-a2006821a093` 已寫入 wrangler.jsonc。
- `wrangler d1 migrations apply club-db --remote` 套用 0001–0005 成功；`PRAGMA foreign_key_check` 無結果，15 張業務表齊全。
- `npm run deploy` 部署 Worker `pcmsgasc-club` 至 https://pcmsgasc-club.iaochenacademic.workers.dev ，版本 ID `b20a6575-1b25-4ca2-b92c-df99f21d279a`（workers.dev 子網域 `iaochenacademic`）。
- 以本機隨機 48 位元組經管道寫入 `SESSION_SECRET`、`CHECKIN_SECRET`，值未顯示、未落盤，`wrangler secret list` 確認兩者存在。
- 線上驗證：首頁、SPA 路由、favicon 皆 200；CSP、X-Frame-Options DENY、Referrer-Policy 標頭存在；未登入 `/api/auth/me`、`/api/classes`、`/api/leaderboard` 回 401；缺 Origin 的登入回 403；不存在帳號登入回 401 通用錯誤（證實 Durable Object 與 D1 綁定可用）。內建瀏覽器 375px 手機寬度登入頁正常、無橫向捲動，主控台僅有預期的未登入 401。

2026-11-13 正式成員匯入（使用者明確指示）：來源為使用者放在倉庫根目錄的成員表（未追蹤、未提交；無表頭，A 班別、B 座號、C 姓名、D 學號、E 密碼僅 admin 有值）。**使用者在獲告知風險後明確決定：學生初始密碼為學號去掉開頭 s 的數字**，偏離本倉庫「逐人安全隨機生成」規則；學生 must_change_password=1，首次登入強制改密，另有 10 次失敗鎖 5 分鐘。admin 使用來源表密碼、不強制改密。因使用者不需自建 API token，改以本機腳本（工作階段暫存目錄）讀表 → bcrypt cost 12 雜湊 → 產生 `INSERT … ON CONFLICT(student_id) DO NOTHING` SQL 於倉庫外 `D:\pcmsgasc-private`，再以已登入的 Wrangler 執行 `wrangler d1 execute club-db --remote --file`。過程只輸出筆數，不輸出姓名、密碼或雜湊；結構檢查時曾於對話中顯示來源表第一列（亂碼）。遠端核對：admin 1 名（不強制改密）、member 68 名（皆強制改密）。含雜湊的 SQL 與中間 JSON 已刪除。未以真實帳號登入線上站驗證。

2026-11-28 學校 Google 登入與訪客頁調研：結論與分階段計畫見 [google-login-plan.md](google-login-plan.md)。建議在 Worker 內自行實作 Google 登入（Cloudflare Access 免費版上限 50 人，不符免費方案要求）。主要阻礙為 Workspace for Education 預設封鎖未滿 18 歲學生使用未設定的第三方應用，需學校 IT 配合。僅文件，未改程式、未執行測試。同日使用者確認：網域 `g.puiching.edu.mo`、電郵可由學號推得、先自行實測再決定是否聯絡 IT、保留 admin 密碼登入、訪客頁先放活動與日常動態；計畫已據此分為 0–5 階段。其後使用者更正網域為 `g.puiching.edu.mo`，電郵格式為 `1234567-8@g.puiching.edu.mo`（學號去 s，前 7 碼與末碼以 - 分隔），其餘計畫確認；第一版訪客頁不放聯絡方式。

2026-11-28 第 0 階段探針（未提交）：新增 `probes/google-login/`（獨立 Worker，無任何綁定、不存資料、不建 Session，結果頁只顯示是否成功、`hd` 值與三項是／否），先寫 `tests/google-probe.test.ts` 10 項並確認因模組不存在而失敗，實作後通過；tsconfig 加入 `probes`。依序 `npm test`（8 檔 91/91）、`npm run typecheck`、`npm run lint`、`npx eslint probes`、`npm run build`、`npm run worker:check`、探針 `wrangler deploy --dry-run` 全部通過。已部署 `pcmsgasc-google-probe`（https://pcmsgasc-google-probe.iaochenacademic.workers.dev ，版本 `ca3aef3d-d078-47c5-ac7a-6d67a995ac81`），隨機 `PROBE_SECRET` 經管道寫入未顯示；線上首頁 200、偽造回呼 400。之後因 Google「發布應用」要求品牌頁填寫首頁與隱私政策，先加 1 項測試（確認失敗）再新增 `/privacy` 頁，探針測試 11/11、typecheck、eslint 通過，重新部署版本 `72842ec7-fe2c-46d2-b4a3-62f88b9bf1c4`，線上 `/privacy` 200（未重跑全套 test／build／worker:check）。使用者以個人 Google 帳號建立 OAuth 用戶端（外部、品牌頁填首頁與 `/privacy`、已發布），client ID 由使用者提供後經管道設定，client secret 由使用者在終端私人輸入；`wrangler secret list` 確認三個秘密皆存在，線上 `/start` 302 到 Google 並帶 `hd=g.puiching.edu.mo`，跟隨後到達 Google 帳號選擇頁（無 redirect_uri_mismatch／invalid_client）。使用者實測結果（截圖）：學校帳號登入成功，`hd` = `g.puiching.edu.mo`，電郵已驗證、符合 `1234567-8@` 格式，**不需聯絡學校 IT**；個人 Gmail 在 Google 帳號選擇頁即無法輸入（`hd` 參數使 Google 只接受學校帳號），伺服器端仍以 `hd` 宣告把關（單元測試涵蓋）。測試帳號是否為未滿 18 歲學生帳號待使用者確認。探針暫時保留，因 Google 品牌頁的首頁與隱私政策指向它；正式登入上線並改指主站後再以 `npx wrangler delete --config probes/google-login/wrangler.jsonc` 刪除。

2026-11-28 學校 Google 登入（第 2、3 階段，未提交、未部署）：
- migration `0006_google_login.sql`：`members` 新增 `email`、`google_sub`（各唯一索引），依學號回填學生電郵（`s12345678` → `1234567-8@g.puiching.edu.mo`，不符格式者留空、admin 不填），`account_audit` 以「備份→刪除→原名重建→插回」加入 `google_link`／`google_unlink`。
- 後端：`worker/google-auth.ts` 伺服器端授權碼流程（PKCE、state、nonce、5 分鐘加密暫存 Cookie `__Host-club_oauth`，金鑰由 SESSION_SECRET 域分離導出），以 Google JWKS 驗 ID token 的 iss／aud／exp／nonce，要求 `hd = g.puiching.edu.mo` 與 `email_verified`；先以 `google_sub`、再以未綁定的電郵比對社員，經該帳號 Durable Object 的 `googleLogin` 建立 Session。首次綁定時把初始密碼換成未知隨機密碼、清除改密要求並撤銷舊 Session（即該生的密碼登入自動停用，管理員重設密碼可恢復）；密碼鎖定不影響 Google 登入；admin 不接受 Google。失敗一律導回 `/?login=denied|expired|failed|cancelled|unavailable`，未設定 client secret 時回 `unavailable`。
- 管理：成員列表顯示電郵與「已綁定 Google」（不輸出 Google ID），可編輯電郵（小寫、格式與重複檢查）、新增學生時依學號自動帶出電郵、「解除 Google」撤銷登入並記審計；`/api/auth/me` 回傳 `googleLinked`，已綁定者帳號設定頁改顯示登入方式說明而非改密表單。
- 前端：登入頁以「使用學校 Google 帳號登入」為主，密碼登入收在「管理員／帳號密碼登入」；修正成員表單學號欄 `pattern` 在新版瀏覽器（v 旗標）無效的既有問題。
- 設定：`wrangler.jsonc` 新增 `vars.GOOGLE_CLIENT_ID`（非秘密）；`GOOGLE_CLIENT_SECRET` 需以 `wrangler secret put` 設定。
- 驗證：先寫 `tests/google-auth.test.ts`（22 項）並確認因模組不存在而失敗，另為 `/api/auth/me` 的 `googleLinked` 先加測試確認失敗再實作；`tests/auth-helpers.ts` 改為同時套用 0001 與 0006。依序 `npm test`（9 檔 113/113）、`npm run typecheck`、`npm run lint`、`npx eslint probes`、`npm run build`、`npm run worker:check` 全部通過，`dist/` 掃描無雜湊、秘密名稱或 gmail。本機：因 wrangler.jsonc 加入 database_id，本機 D1 改用新檔（舊驗收資料仍在原檔，另備份於工作階段暫存目錄）；套用 0001–0006 成功、`foreign_key_check` 無結果；建立虛構管理員 `qa-google-admin`（隨機測試密碼存於工作階段暫存目錄）與虛構學生 `s0000001a`，內建瀏覽器確認登入頁錯誤提示與網址清除、未設 secret 時導回 unavailable、新增學生自動帶出 `0000001-a@g.puiching.edu.mo`、375px 手機登入頁無橫向捲動。**未以真實 Google 帳號走完整登入流程**（本機無 client secret，遠端尚未部署）。

2026-11-28 學生只用 Google、長期保持登入（使用者要求：學生不需要任何初始密碼或密碼；網頁 Google 登入一次後長期保持，除非主動登出）。未提交、未部署：
- 學生無密碼：`password_hash` 改用非 bcrypt 標記 `NO_PASSWORD`（`!google-only`）。migration 0006（尚未在遠端套用，故直接修改）把所有學生改為無密碼、清除改密要求、`session_version` +1 並刪除學生既有 Session；管理員密碼不變。新增學生不產生密碼、`must_change_password = 0`；重設學生密碼回 400；管理員改為學生時密碼即停用；密碼登入對無密碼帳號以 DUMMY_HASH 做同成本比對後拒絕；改密對無密碼帳號回 400。Google 首次綁定不再計算 bcrypt。私人匯入工具同樣不給學生密碼並依學號帶出電郵（CLI 說明同步更新）。
- 保持登入：學生 Session 與 Cookie 365 天、管理員 30 天，每次已驗證 API 請求滑動續期（`sessionLifetime(role)`）；Cookie 為持久 Cookie，關閉瀏覽器不會登出。
- 介面：成員管理對學生隱藏「重設密碼」，顯示「已綁定 Google／未用 Google 登入」；新增學生不再出現一次性密碼視窗；登入頁密碼區改為「管理員登入」；學生帳號設定頁說明以 Google 登入並保持登入至登出、共用電腦記得登出。
- 文件：AGENTS.md 安全邊界、README、OPERATIONS.md、auth-api.md 已改為「學生只用學校 Google、不設密碼」。
- 驗證：先在 `tests/google-auth.test.ts` 新增／改寫測試（無密碼學生、遷移、Session 年限與續期、建立／重設／降級規則）與 `tests/auth-import.test.ts`，確認失敗後實作；既有 `auth-http`、`auth-service` 中重設與初始密碼測試改以第二位管理員為對象，學生滑動期限改為一年。依序 `npm test`（9 檔 119/119）、`npm run typecheck`、`npm run lint`、`npx eslint probes`、`npm run build`、`npm run worker:check` 全部通過，`dist/` 掃描乾淨。本機：刪除今日新建的本機 D1 檔（舊驗收資料檔 `e735…` 未動）後重新套用 0001–0006、`foreign_key_check` 無結果，重建虛構 `qa-google-admin`；內建瀏覽器新增虛構學生 `s0000001a`，未出現密碼視窗、電郵自動帶出、無「重設密碼」按鈕，D1 確認為無密碼標記且不需改密，以學號推得的值做密碼登入回 401；主控台僅預期的未登入 401。**仍未以真實 Google 帳號走完整流程。**

2026-11-29 正式部署 Google 登入（使用者要求先部署以便查看介面）：程式自上次全套檢查（119/119 等）後未再改動，只改文件。遠端操作前取得 D1 Time Travel 書籤 `0000000a-00000000-00005132-641a8b2798376601f0dd8e1d1ba0e552`（可用 `wrangler d1 time-travel restore club-db --bookmark=…` 回復）。遷移前彙總：admin 1、學生 68（其中 1 名已自行改密）、Session 3、帳號審計 1。`wrangler d1 migrations apply club-db --remote` 套用 0006 成功；之後：學生 68 名皆有學校電郵且格式正確、皆為無密碼標記、無須改密；admin 密碼未變；Session 剩 1（學生 Session 已清除）；審計 1 筆保留；`PRAGMA foreign_key_check` 無結果。`npm run deploy` 部署版本 `06ec52d7-6615-49d0-bc42-5f9712f6cfc7`（含 `GOOGLE_CLIENT_ID` 變數）。線上：首頁 200；未設 client secret 前 `/api/auth/google/start` 導回 `/?login=unavailable`；未登入 `/api/auth/me` 401；學生密碼登入 401。使用者隨後在終端私人輸入正式 Worker 的 `GOOGLE_CLIENT_SECRET`，並在 Google 用戶端加入正式回呼網址；`wrangler secret list` 確認存在，線上 `/api/auth/google/start` 302 到 Google（帶正式回呼與 `hd`），跟隨後到達 Google 帳號選擇頁，無 redirect_uri_mismatch／invalid_client。使用者以學校帳號在正式網站實測 Google 登入，回報「沒問題」。

2026-12-01 自有網域 `pcmun.org`（使用者在 Namecheap 自費購買，取代含個人名稱的 workers.dev 網址）：使用者把網域加入 Cloudflare（Free 方案），刪除 Namecheap 停放頁的 A／CNAME 記錄（保留 Namecheap 郵件轉發的 MX／TXT），Namecheap 名稱伺服器改為 `michelle.ns.cloudflare.com`、`yew.ns.cloudflare.com`；背景監測於 13:36 UTC 確認 `.org` 註冊局已切換。程式：先寫測試（`tests/security.test.ts` 2 項，確認失敗）再新增 `canonicalRedirect`，`www.` 一律 301 到不含 www 的網域；`wrangler.jsonc` 加入 `pcmun.org`、`www.pcmun.org` 兩個 Custom Domain，`run_worker_first` 改為 `true` 讓頁面請求也先經 Worker（Worker 再交給 ASSETS）。依序 `npm test`（9 檔 121/121）、`npm run typecheck`、`npm run lint`、`npx eslint probes`、`npm run build`、`npm run worker:check` 全部通過；本機 Worker 確認頁面、靜態檔、圖片、`/api/health` 200、`/api/auth/me` 401、CSP 與 X-Frame-Options 仍在（本機 dev 會改寫 Host，www 轉址只由單元測試驗證）。`npm run deploy` 版本 `44ce1167-8ac2-4a48-9690-85a95cdb7736`；線上 `https://pcmun.org/` 與 `/api/health` 200、憑證有效，`https://www.pcmun.org/members` 301 到 `https://pcmun.org/members`；`/api/auth/google/start` 帶 `redirect_uri=https://pcmun.org/api/auth/google/callback`，在 Google 端尚回 `redirect_uri_mismatch`，使用者隨後在 Google Cloud 加入新回呼網址與授權網域 `pcmun.org`，複查跟隨後到達 Google 帳號選擇頁、不再有 redirect_uri_mismatch。舊 workers.dev 網址仍可用。

2026-12-02 微信內登入問題：使用者回報在微信內按 Google 登入出現 `redirect_uri_mismatch`。查證為微信以 `http://pcmun.org` 開啟、網站未強制 https，回呼網址因此送出 `http://…`。先寫測試（`tests/security.test.ts` http→https 單次轉址、HSTS；新 `tests/browser.test.ts` 內建瀏覽器辨識），確認失敗後實作：`canonicalRedirect` 對非本機主機把 http 升級為 https 並同時去掉 www；`protectResponse` 加 `Strict-Transport-Security: max-age=31536000`；`web/browser.ts` 辨識微信及其他 App 內建瀏覽器，登入頁顯示「微信內無法使用 Google 登入」指引（右上角「···」→ 在瀏覽器打開）與複製網址按鈕（Google 政策禁止在內嵌瀏覽器登入，錯誤 `disallowed_useragent`，網站無法繞過）。依序 `npm test`（10 檔 125/125）、`npm run typecheck`、`npm run lint`、`npx eslint probes`、`npm run build`、`npm run worker:check` 全部通過。部署版本 `189c6177-1414-4553-a557-8a91f0095a04`；線上 `http://pcmun.org/`、`http://pcmun.org/api/auth/google/start`、`http://` 與 `https://www.pcmun.org/members` 皆 301 到 `https://pcmun.org/…`，HSTS 標頭存在，Google 回呼一律為 https，線上 JS 含微信指引。微信內實際畫面未在本機模擬（內建瀏覽器無法偽造 UA），待使用者以手機確認。

2026-12-02 移除微信指引：使用者在微信實測可正常打開 Google 登入畫面，要求刪除該提示。已移除登入頁指引、`web/browser.ts` 與 `tests/browser.test.ts`；http→https 與 www 轉址、HSTS 保留。依序 `npm test`（9 檔 123/123）、`npm run typecheck`、`npm run lint`、`npx eslint probes`、`npm run build`、`npm run worker:check` 全部通過；部署版本 `953c2096-6cc6-4df6-a454-eb6d9be4a2ab`，線上 JS 已無微信提示、保留 Google 登入按鈕，`http://pcmun.org/` 仍 301 到 https。

2026-12-02 介面文案整理（未提交）：使用者要求審查全站「像 AI 生成」的文字與圖示後立即修改，只改 `web/` 文案、圖示與兩個 CSS 類名，未改 API、資料或權限邏輯。刪除各頁抒情副標（首頁、活動、排行榜、關於、封存、分數修正）；把快照、積分流水、差額、週期、在籍、東八區等系統用語改為口語（截止名單、積分紀錄、學期、澳門時間），學生端統一稱「簽到碼」「管理員」；簽到須知改為指向「請假申請」；導覽與頁面標題統一（我的紀錄、門檻與計分、截止待審），「開發致謝」改為「關於本站」並移除「介面設計 Local Codex」一列；提交按鈕不再加箭頭，站內跳轉不再用外連箭頭，移除分數修正、封存、登入頁的裝飾大圖示，截止待審改用 UserCheck 圖示、帳號設定改用與頂欄一致的人像圖示；重複的隱私提示與數字卡附註刪減，彈窗開頭重述課次的提示框改為一行灰字；`.card-dark` 改名 `.card-subtle`、`.qr-display` 改名 `.code-display`。密碼長度錯誤分成「至少 12 個字元」與「太長」兩種提示，72 位元組檢查保留。驗證：依序 `npm test`（9 檔 123/123）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。內建瀏覽器以 Vite 開發伺服器加頁面內虛構 mock 資料（未啟動 Worker、未接觸任何 D1）逐頁檢視：登入頁、學生 8 頁、管理員 14 頁及簽到碼、結課確認、出勤登記彈窗皆正常顯示新文案；375px 手機總覽無橫向捲動；主控台僅有掛上 mock 前對未啟動後端的 502。未在本機 Worker 或線上以真實帳號實測。

2026-12-02 社徽配色（未提交）：使用者比較「現有 Tailwind 藍灰／規劃中的米白深藍霧金／社徽藍綠」三套示意後選擇社徽色。只改 `web/styles.css`：色值取自社徽（學會藍 `#30508f`、學會綠 `#328035`、天藍 `#d3e8f5`），文字改為深藍 `#1d2b45`，側欄與分隔線改淡藍調；目前所在的導覽項目為天藍底加綠色左邊線；成功、危險、警告色調整為與藍綠協調的較沉色；原本寫死的 Tailwind 灰色改用變數。以 WCAG 公式計算主要文字／底色對比，皆 ≥ 5.1:1。`design/` 規劃的米白深藍霧金方案未採用。驗證：依序 `npm test`（9 檔 123/123）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過；內建瀏覽器以 Vite 加虛構 mock 資料檢視管理員課次與點名、學生排行榜（標籤、本人列）與 375px 手機簽到頁，顏色正常、無橫向捲動。未在線上實測。

2026-12-02 去圖示、排版與大陸用語（未提交）：依使用者五點意見修改。（1）側欄改為純文字導航，桌面版移除頂欄（原只重複頁名），賬號設置、退出登錄、關於本站改為側欄底部文字鏈接；只保留手機底部標籤欄圖示；按鈕上的裝飾圖示（新增、下載、複製、鑰匙等）與搜索框放大鏡移除，保留關閉、顯示密碼、載入轉圈與 Google 標誌。（2）字體改用 Segoe UI（英數）＋蘋方 SC／微軟雅黑，正文 15px、行高 1.7，字號層級收斂，分數不再用等寬字體而改用等寬數字。（3）去掉所有「 · 」分隔，改用逗號、括號或空格；日期改為「12月4日」（非今年才顯示年份），時間段寫「至」或「–」。（4）週期／學期一律改稱「段」，當前稱「今段」，導航分組「段末結算」、頁面「封存與新段」。（5）用語改為大陸說法但保留繁體字（使用者選擇）：登錄、賬號、設置、數據、導出、保存、刷新、加載、郵箱、班級、批准／駁回、記錄、創建、聯繫等，引號改為“”；範圍含 `web/` 與 `worker/` 錯誤信息及 CSV 表頭（排行榜表頭「免面試達標」改為「免面試」並更新對應測試）；並刪去多數頁面說明、指標附註、首頁“常用操作”與重複須知。驗證：依序 `npm test`（9 檔 123/123）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過；內建瀏覽器以 Vite 加虛構 mock 資料逐頁檢視學生 8 頁、管理員 10 頁與登錄頁文字，並截圖確認桌面側欄、375px 手機頁面與“更多”面板，無橫向捲動。未在線上實測。

2026-12-02 推送與部署（使用者要求）：上述配色、去圖示、排版與大陸用語改動以 commit `f4f0229` 推送至 GitHub `claude/google-login`。本次無 migration 與 wrangler.jsonc 變更，未動遠端 D1。部署前：`npm run build` 後掃描 `dist/` 無 bcrypt 雜湊、秘密名稱、gmail 或私鑰；本機 Worker 因 `wrangler dev` 把 Host 改為 pcmun.org 且以 http 轉送，會被 https 轉址導回自身（開發環境限制，非本次引入），改加 `--upstream-protocol https` 後首頁、靜態檔、`/api/health` 200，`/api/auth/me` 與 `/api/admin/members` 未登錄 401，錯誤密碼回新用語 401，CSP、X-Frame-Options、HSTS 仍在，登錄頁顯示正常。Cookie 與 Session 程式本次未改，未以帳號重新實測；手機版已於前述 mock 檢查。`npm run deploy` 版本 `b14bccf9-be3c-4fee-9ba2-18131bffe9d5`；線上 `https://pcmun.org/`、`/api/health` 200，`/api/auth/me` 401，`http://pcmun.org/` 與 `https://www.pcmun.org/members` 301 到 `https://pcmun.org/…`，HSTS 存在，線上 JS 含“今段積分”“封存與新段”“退出登錄”。未以真實帳號登錄線上站驗收。

2026-12-05 學生端反饋修改（未提交、程式未部署）：依使用者意見修改，新文案皆為繁體。（1）登錄頁：“社員”改“成員”，刪去“請選擇 @g.puiching.edu.mo 結尾的賬號”（連同 `.auth-hint` 樣式），“只有學會名單內的賬號可以登錄”改為“只有學會成員可以登錄”。（2）段名稱：學會一年分第一段、第二段、第三段；網站從 2026–2027 第二段起使用。新增 migration `0007_cycle_names.sql` 把初始段“第一期”改名為“第二段”；`POST /api/admin/cycles` 只接受這三個名稱（`shared/domain.ts` 的 `cycleNames`），“封存與新段”的名稱輸入框改為下拉選擇，預設為下一段。原寫“今段”處改顯示當前段名（如“第二段積分”“第二段排名”，查看選單預設項亦同），空狀態改為“還沒有課堂”“還沒有活動”。（3）我的記錄：積分記錄數字不再帶“筆”。（4）排行榜：刪去“時間點”快照選單；紅線附註改為“等於或低於紅線會讓你陷入十分危險的境地！”，標記“待定”改為“紅線”，刪去“待定不等於淘汰”提示，“暫不顯示待定標記”改為“暫不顯示紅線”（管理員截止待審頁的“待定”未改）。（5）賬號設置：學生的“學號”改稱“賬號”，Google 說明改為“設備將保持登錄直到退出。”，刪去公用電腦、更換 Google 賬號及“姓名或班級有誤”等句。（6）關於本站：簡介改為“關於國研和培正模聯的一切！”，參考區只列許可證，不再提及 Clunite（README 仍保留原有致謝）。請假須知待與使用者討論後重寫。

驗證：先在 `tests/club.test.ts` 新增段名稱測試（初始段為第二段、拒絕其他名稱）並確認失敗，既有封存測試改用“第三段”；實作後依序 `npm test`（9 檔 124/124）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過（最後一次修改後重跑一次全套）。內建瀏覽器以 Vite 加頁面內虛構 mock 資料檢視登錄頁、學生首頁、排行榜、我的記錄、賬號設置、關於本站文案。遠端 D1（使用者授權修改數據庫）：先記 Time Travel 書籤 `0000004d-00000000-00005139-fc8a13d6714de09b8b12b98dc8e18c03`，`wrangler d1 migrations apply club-db --remote` 套用 0007，查詢確認唯一的段 `initial` 由“第一期”改為“第二段”。前端與 Worker 程式尚未部署。

2026-12-05 提前請假與請假表格（未提交、未部署；使用者與我討論後決定規則）：
- 規則：課前請假不設期限；課堂未公布時，學生或管理員可選今天至本學年 6 月底（今學年為 2027-07-01 前）的任一星期五按日期請假，管理員可先行審批；該日第一節課公布（創建）時，請假自動掛到該課，已批准者直接記入出勤；管理員亦可在課堂公布後再審批，照舊結算。到了該日結束仍沒有課堂，請假自動作廢（不存狀態，查詢時以 `void` 顯示；作廢後不能審批、撤回，之後補建的課堂也不會套用）。學生課後補請假須在上課當天（澳門時間）提交，管理員登記不受此限。課堂取消時，按日期提交的請假脫離該課；未開啟的課堂改期時，脫離並刪除其已記入的請假出勤，再掛上新日期的請假。審批時若課堂剛好公布，回 409 請刷新，避免漏記出勤。
- 數據：migration `0008_leave_by_date.sql` 重建 `leave_requests`，`class_id` 改為可空，新增 `leave_date` 及「每人每日只能有一份待審核或已批准」唯一索引；原有資料原樣複製。
- 表格：管理員可下載「請假明細」（日期、課堂或“尚未公布”、學生、假別、理由、狀態、來源、時間、審核說明）及「請假統計」（每名學生各假別已批准次數、合計、待審核、已駁回），按所選段導出；請假審批頁與操作記錄頁皆有下載按鈕。CSV 下載邏輯移到 `web/api.ts` 的 `downloadCsv`。
- 介面：申請表的課堂選單分為“已公布的課堂”與“課堂尚未公布的星期五”；記錄顯示“課堂尚未公布”或“當天沒有課堂”，新增“已作廢”標記；請假須知重寫為六條完整句子。
驗證：先寫 `tests/leave-ahead.test.ts`（8 項：日期限制、公布時結算、管理員按日期登記、作廢、取消與改期脫離、審批競態、當天截止、兩種 CSV），確認全部失敗後實作。依序 `npm test`（10 檔 132/132）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。本機 D1（`.wrangler/acceptance`，虛構資料）以 Wrangler 套用 0007、0008 成功，`foreign_key_check` 無結果、索引齊全。內建瀏覽器以 Vite 加虛構 mock 資料檢視學生請假頁（選單 1 節已公布課堂加 28 個星期五、須知、待審核／已作廢／已批准記錄）與管理員請假審批頁（兩個下載按鈕、登記請假彈窗選單與說明）；未實際點擊下載。遠端 D1 尚未套用 0008。

2026-12-05 學生搜索下拉框與部署（使用者要求修改後部署，未提交）：新增 `MemberPicker`（`web/ui.tsx`）：按下後展開面板，頂部是搜索框（按姓名、班級或賬號篩選），下方為學生列表；方向鍵移動、Enter 選定、Esc 只收起面板而不關閉彈窗、點擊外部收起。取代四處學生下拉選單：登記請假、成員積分記錄的“查看成員”、活動參與登記、分數修正。請假選單分組“課堂尚未公布的星期五”改為“其他日期（星期五）”。
驗證：依序 `npm test`（10 檔 132/132）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過；內建瀏覽器以 Vite 加虛構 mock 資料確認登記請假彈窗的搜索（輸入“陳”只剩一名在籍學生）、Enter 選定、Esc 不關閉彈窗及新分組名稱；其餘三處只經型別檢查，未在瀏覽器逐一操作。
部署：`dist/` 掃描無 bcrypt 雜湊、秘密名稱、gmail 或私鑰。遠端 D1 先記 Time Travel 書籤 `00000050-00000016-00005139-ebbbc9084e965b2913762089eaf9cb90`（套用前遠端 `leave_requests` 為 0 筆），`wrangler d1 migrations apply club-db --remote` 套用 0008 成功，`foreign_key_check` 無結果、索引齊全、成員 69 名。`npm run deploy` 版本 `400b8d00-d343-4103-8980-e4aeccddbbc5`。線上：`https://pcmun.org/` 與 `/api/health` 200，未登錄 `/api/auth/me`、`/api/leave` 401，`http://pcmun.org/` 301 到 https；線上 JS 含新請假須知、“其他日期（星期五）”、搜索框、紅線說明、關於本站新簡介與請假表格按鈕，不再含“社員”“時間點”“Clunite”；內建瀏覽器確認線上登錄頁新文案。未以真實賬號登錄線上站驗收。主控台另見 Cloudflare Web Analytics 腳本被本站 CSP（`script-src 'self'`）阻擋，屬既有情況，本次未處理。

2026-12-10 請假須知改為問答（使用者口述內容，要求改完後部署；未提交）：學生請假頁的六條須知換成三組問答（`.faq` 樣式）：“最晚什麼時候要交？——課前隨時交，課後請在課堂當天之內提交。”“請假會扣分嗎？——批准後不會扣分。”“可以撤回請假嗎？——在管理員審批前，你可以在下面的記錄裡按“撤回”。”。請假規則與程式邏輯未變。驗證：依序 `npm test`（10 檔 132/132）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過（調整問答間距後重跑一次全套）；內建瀏覽器以 Vite 加虛構 mock 資料確認學生請假頁的問答內容與間距；`dist/` 掃描乾淨。`npm run deploy` 版本 `7f93eef8-aee2-4c8d-95b6-c9a3ee4b73ef`；線上首頁與 `/api/health` 200、未登錄 `/api/leave` 401，線上 JS 含三組問答、不再含舊須知。未以真實賬號登錄查看。

2026-12-10 簽到到時自動開啟（使用者要求；未提交、未部署）：原本新建課次為“尚未開啟”，須管理員按“開啟課堂簽到”學生才能簽到。現在 `openDueClasses`（`worker/club-classes.ts`）把當前段內已到簽到開始時間的未開啟課次改為已開啟，`opened_at` 固定為簽到開始時間（多個請求同時觸發時簽到碼一致；不寫審計，因非人手操作）；在處理 `/api/classes`、`/api/checkin`、`/api/overview` 與 `/api/admin/classes…` 請求前執行，已取消、已封存段的課次不受影響。管理員仍可提前開啟，按鈕改名“提前開啟簽到”；新增課次表單說明改為“到了簽到開始時間，簽到會自動開啟”，管理員首頁待處理提示改為“簽到時間已過，仍未結課”。
驗證：先在 `tests/club.test.ts` 新增 2 項（到時自動開啟、簽到碼不變、經簽到／管理員取碼／首頁觸發、取消的不開啟）並確認失敗；實作後 4 項既有測試因假設“過了時間仍未開啟”而失敗，改為在簽到開始前（12:00）或用下週日期建立未開啟課次，檢查內容不變。依序 `npm test`（10 檔 134/134）、`npm run typecheck`、`npm run lint`、`npm run build`、`npm run worker:check` 全部通過。未在瀏覽器檢查。
部署（使用者要求）：`npm run build` 後 `dist/` 掃描乾淨，遠端 D1 無待套用 migration；部署前查詢當前段課次，只有 2026-12-11 一節未開啟（未到時間，不會即時被改）。`npm run deploy` 版本 `f048cdd4-5c94-4121-82d1-586d2c30160d`；線上首頁與 `/api/health` 200，未登錄 `/api/classes`、`/api/checkin` 401，`http://` 301 到 https，線上 JS 含“提前開啟簽到”“簽到會自動開啟”“簽到時間已過，仍未結課”，不再含“保存後還要按”；部署後該課仍為未開啟、`opened_at` 為空。實際自動開啟要到該課簽到開始時間後才會發生，尚未在線上觀察到。

## 尚未完成的正式上線

- 成員表已依使用者要求在 E 欄填入 68 名學生的初始密碼（學號去掉開頭 s；4 個以字母結尾的學號保留尾字母，與匯入一致），admin 列不變，存為倉庫外 `D:\pcmsgasc-private\202627成員.xlsx`，倉庫內原檔已刪除。結構檢查時 admin 密碼曾經由表內超連結屬性顯示於對話中，admin 應登入後立即改密。使用者表示將公開此表，表內含 admin 密碼列，公開前須刪除。
- 學生初始密碼可由學號推得，學生應盡快登入改密；未改密前同學可冒用。
- 尚未確認帳戶方案為 Workers Free（Wrangler 無法讀取方案）；需使用者在 Cloudflare 控制台核對。
- 尚未在雲端完成實際登入、改密、簽到、Cookie 屬性、匯出與 100 人並發驗收；帳號已匯入，待使用者以 admin 及一名學生實際登入確認。
- 本次部署未另建獨立測試 D1：使用者選擇以真實資料試用，因此 `club-db` 即為承載真實資料的環境。
- wrangler.jsonc 的 database_id 變更與本文件尚未提交。

本機測試通過不代表已正式上線。操作方式見 [管理、部署與回退](OPERATIONS.md)。
