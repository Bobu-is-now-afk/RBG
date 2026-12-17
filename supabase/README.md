# RBG 訂單儲存與 Discord 通知

兩個前台（含 /?showcase）與 CMS 共用 API。先在獨立的 Supabase 測試專案及私人測試頻道驗證，正式環境使用另一組設定。

1. 在 Supabase SQL Editor 對空白專案執行 schema.sql 一次。啟用 Data API、Vault、pg_cron 和 pg_net。檢查 anon 和 authenticated 無法讀寫訂單、登入資料及 RPC。
2. 切換前暫停收單，從仍可存取的舊環境核對訂單編號、筆數、總額及狀態。舊版 /tmp 可能分散於多個執行個體，單次 CMS 匯出無法證明完整性。由授權管理員經受控通道保留原始訂單欄位並匯入，保留 order_code，讓 Postgres 產生 id。核對結果後才執行 notifications.sql，避免補發歷史訂單。舊登入需要重新登入。
3. 在 Vercel 對應環境設定 SUPABASE_URL、SUPABASE_SECRET_KEY 和 CMS_PASSCODE。採用獨立的後端 secret key。Production 缺少 Supabase 設定時會拒絕啟動。開發測試可用本機 SQLite。
4. 在私人 Discord 頻道建立 Incoming Webhook。把網址直接填入 Vercel 的 DISCORD_WEBHOOK_URL。將 DISCORD_CRON_SECRET 同步至 Supabase Vault 的 rbg_discord_cron_secret，並將完整 HTTPS 網址（正式環境為 https://rbg-plum.vercel.app/api/internal/discord）存入 Vault 的 rbg_discord_endpoint。只在服務管理介面設定機密，避免放入 SQL、Git、前端或日誌。排程需要可直達該端點，受保護的 Preview 可能拒絕呼叫。
5. 部署後確認 /api/health 回傳 storage=supabase。以合成資料從展示版下單，驗證私人頻道收到一則摘要，重新部署後用前台查單和 CMS 讀回。驗證 CMS 新增也會通知，修改狀態不會重發。測試環境模擬 Discord 失敗，核對排程重試。
6. 每筆新訂單在同一交易建立一筆工作。首次嘗試在 API 回應前執行，排程每分鐘在有待處理工作時呼叫一次，每次最多兩筆，每筆最多五次。送達後若回執遺失，可能重複，請按訂單編號核對。刪除訂單會一併移除待發工作。下列查詢只讀取數量。

~~~sql
select count(*) filter (where sent_at is null and attempts < 5) as pending,
       count(*) filter (where sent_at is null and attempts = 5 and due_at <= now()) as exhausted
from public.rbg_discord_jobs;
~~~

## 回滾

通知故障時暫停 Supabase 的 rbg-discord-retry 排程，移除 Vercel 的 DISCORD_WEBHOOK_URL 並重新部署。工作會繼續排隊，恢復前先核對積壓。資料庫切換失敗時暫停收單，保留 Postgres 資料和工作，修復後對帳再開放。若需回退程式，可還原 PR 或回退 Vercel 部署，舊版只能在停止收單及限制後台存取時使用，因為它會寫入暫存 SQLite 並容許預設登入。
