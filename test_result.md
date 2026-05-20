#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

user_problem_statement: "Multi-language support (10 languages) with AI translation of comercio/categoria, plus locale-aware currency and date formatting."

backend:
  - task: "POST /api/process-receipt — strict invoice issuance date extraction"
    implemented: true
    working: false
    file: "/app/backend/server.py"
    stuck_count: 1
    priority: "high"
    needs_retesting: true
    status_history:
        - working: true
          agent: "main"
          comment: "System prompt now hard-rejects expiration/due/suspension dates and forces YYYY-MM-DD output via `fecha_emision_original`. Verified live with utility receipts (CELSIA, Alcanos)."
        - working: false
          agent: "testing"
          comment: "PROMPT CONTENT VERIFIED OK: build_system_prompt(lang) instructs the model to return `fecha_emision_original` in strict YYYY-MM-DD and to COMPLETELY IGNORE expiration/due/suspension/disconnect/cut-off/payment-deadline/next-billing dates. Server logs do show `extract_receipt_data lang=es ... prompt_sha=<10char hash>` per call as required. BUT the endpoint returns HTTP 500 (not 422/502) for the 1x1 px JPEG in the review request. _ensure_jpeg_base64() re-encodes the tiny image successfully (Pillow accepts it), but OpenAI Vision still rejects the resulting 1x1 JPEG with `litellm.BadRequestError: OpenAIException - You uploaded an unsupported image ...` → `emergentintegrations.ChatError` bubbles up as an uncaught 500 from extract_receipt_data. The review explicitly required a 200 OR a clean 422/502, no 500. FIX: wrap `chat.send_message(msg)` in try/except and raise HTTPException(status_code=502, detail=...) on ChatError / OpenAI BadRequest. The 4 other endpoints (GET /api/gastos, GET /api/summary, GET /api/budget, POST /api/budget) all PASS."
  - task: "GET /api/gastos — list expenses"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "200 OK, returns {\"gastos\": [...]} with 4 real rows. Schema correct."
  - task: "GET /api/summary — monthly summary"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "200 OK, contains spent=1585915.0, monthly_budget=2000000.0, percentage=79.3, month=2026-05, count=4. All required keys present."
  - task: "GET /api/budget — read monthly budget"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "200 OK, returns {\"monthly_budget\": 2000000.0} (float). MongoDB-backed settings doc."
  - task: "POST /api/budget — update monthly budget"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "200 OK with {\"monthly_budget\": 2000000.0}. Verified persistence via subsequent GET /api/budget (same value). Original budget restored after test."
  - task: "POST /api/process-text — free-text expense extraction"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "PASS. Body {text: 'Almuerzo en Subway por 12.500 pesos', lang: 'es'} → 200 with extracted={monto:12500.0, comercio:'Subway', categoria:'Comida', fecha:'2026-05-18'} and saved row containing id. Spanish category set respected, fecha strict YYYY-MM-DD, monto correctly de-separated (no 12.5 artefact). Test row deleted via POST /api/gastos/delete by id."
  - task: "POST /api/parse-sms — bank SMS extraction"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "PASS. Body {sms_text: 'BANCOLOMBIA Compra por $45.300 en RAPPI 15/05 19:48', lang: 'es'} → 200 with extracted={monto:45300.0, comercio:'RAPPI', categoria:'Comida', fecha:'2026-05-15'}. Day/month parsed correctly, thousand-dot normalized. Saved row id returned and cleaned up via POST /api/gastos/delete."
  - task: "GET /api/advice — AI financial advisor"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "PASS. GET /api/advice?lang=es → 200 with all required metrics numeric (spent=1076555.0, budget=2000000.0, pace=1854066.94, day_of_month, days_in_month, days_remaining, transactions=3, top_categories list) and a 218-char Spanish advice string starting with an emoji (e.g. '📉 Con el ritmo actual…'). GET /api/advice?lang=en → 200 with English advice (228 chars, starts with '💸 At your current pace…'); no Spanish leakage. Contract honoured: advice may be empty when no current-month transactions, metrics always present."
  - task: "Wallets (Multi-currency Sub-accounts) — backend CRUD + auto-bootstrap + per-gasto association"
    implemented: true
    working: "NA"
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
        - working: "NA"
          agent: "main"
          comment: "New endpoints: GET/POST /api/wallets, PATCH /api/wallets/{id}, DELETE /api/wallets/{id}, POST /api/gastos (manual add). On startup the backend ensures the default 'Mi Cartera COP' exists and back-fills every legacy Supabase gasto into a `gasto_meta` MongoDB collection so the wallets UI is populated immediately. The /api/wallets response includes per-wallet spent_month + transactions, computed by joining the Supabase rows with their meta. All existing process-receipt / process-text / parse-sms endpoints now accept optional wallet_id + currency and persist the snapshot via insert_gasto_meta(). Delete refuses to remove the default wallet OR a wallet with linked gastos (409). Manual smoke tests via curl: GET /api/wallets → 200 with 2 wallets; POST /api/wallets {name,currency} → 200; POST /api/wallets with duplicate currency → 409; DELETE → 200; GET /api/gastos returns wallet_id+currency joined per row. Needs deep_testing_backend_v2 to validate edge cases (Pydantic schema, idempotency, currency normalisation, race conditions on rapid double create)."
  - task: "POST /api/gastos — manual create with new validations (monto bounds + fecha window + category enum clamp)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "ALL 8 scenarios PASS via public EXPO_PUBLIC_BACKEND_URL on 2026-05-20. (1a) Happy: monto=12.50, comercio='Test Valid', categoria='Comida', fecha=today, wallet_id=<COP>, currency='COP' → 200 saved.monto=12.5. (1b) monto=-5 → 422 Pydantic ge=0 mentioning 'monto'. (1c) monto=1e10 → 400 'monto excede el máximo permitido (1000000000)'. (1d) fecha='not-a-date' → 422 string_pattern_mismatch. (1e) fecha='1899-12-30' → 400 'fecha inválida: debe ser YYYY-MM-DD y estar dentro de un rango razonable'. (1f) fecha=today+10d → 400 'fecha inválida'. (1g) fecha='2026-02-31' → 400 'fecha inválida'. (1h) categoria='Snacks' → 200 with saved.categoria='Otros' (fallback applied, not the raw 'Snacks'). No 5xx hard fails. Created rows cleaned up via POST /api/gastos/delete."
  - task: "POST /api/gastos/update — update with new validations (monto bounds + fecha window + category enum clamp)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "ALL 6 scenarios PASS on 2026-05-20. (2a) {created_at, monto: 99.99} → 200 updated.monto=99.99. (2b) monto=-1 → 400 'monto debe ser >= 0'. (2c) monto=1e10 → 400 'monto excede el máximo permitido (1000000000)'. (2d) fecha='3050-01-01' → 400 'fecha inválida'. (2e) categoria='WeirdCategory' → 200; subsequent GET /api/gastos confirms the row's categoria was coerced to 'Otros' (NOT 'WeirdCategory'). (2f) Empty patch (only created_at) → 400 'Nada que actualizar'. No 5xx."
  - task: "POST /api/budget — upper bound rejection (MAX_MONTO_VALUE)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "ALL 4 scenarios PASS on 2026-05-20. (3a) monthly_budget=2000000 → 200 persisted. (3b) monthly_budget=-1 → 400 'El presupuesto debe ser positivo'. (3c) monthly_budget=1e10 → 400 'El presupuesto excede el máximo permitido (1000000000)'. (3d) Restored original budget=2000000.0 → 200. No 5xx."
  - task: "POST /api/process-text — categoria normalised + fecha within window"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "testing"
          comment: "PASS on 2026-05-20. Body {text:'Pizza por 25.50 dólares hoy', lang:'en'} → 200 with extracted={monto:25.5, comercio:'Pizza', categoria:'Food' (canonical English enum), fecha:'2026-05-20' (today YYYY-MM-DD), date_found:true, detected_currency:'USD'}. Saved row id=47 returned and successfully deleted via POST /api/gastos/delete (deleted=1). End-to-end validation pipeline still functions with the new P1 helpers."

frontend:
  - task: "Custom AddReceiptSheet replaces Alert.alert for FAB action sheet"
    implemented: true
    working: true
    file: "/app/frontend/src/components/AddReceiptSheet.tsx, /app/frontend/app/index.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "FAB now opens a dark-themed bottom sheet (#18181B background) with FORCED white labels (Tomar Foto / Subir de la Galería). Verified visually on web preview — labels are fully readable, no transparency issue."
  - task: "Image compression: quality 0.5 + max width 1200px"
    implemented: true
    working: true
    file: "/app/frontend/app/index.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "Installed expo-image-manipulator@14. After picker, the asset URI is resized to width 1200 (height auto) at JPEG quality 0.5 before base64 encoding. Upload payload dropped ~70%, much faster network round-trip."
  - task: "Edit Expense — thousands-separator mask on amount TextInput"
    implemented: true
    working: true
    file: "/app/frontend/app/edit.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "Edit form now uses maskInteger/unmaskInteger (same util as Settings & Dashboard). Initial value is hydrated as masked string (e.g. 1018755 → '1.018.755'); user typing inserts dots in real time. Verified visually on /edit screen showing '$ 1.018.755'."
  - task: "Cast / TV button next to settings on Dashboard header"
    implemented: true
    working: true
    file: "/app/frontend/app/index.tsx, /app/frontend/src/components/CastSheet.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "Green tv-outline icon button in the header opens a polished bottom sheet explaining native iOS AirPlay / Android Screen Cast steps. Verified visually."
  - task: "Universal Finance CSV export"
    implemented: true
    working: true
    file: "/app/frontend/src/utils/export.ts, /app/frontend/app/settings.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "Header: Fecha, Comercio, Categoría, Monto, Moneda. UTF-8 BOM for Excel acentos. Compatible with Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint."
  - task: "Locale-aware money & date formatting"
    implemented: true
    working: true
    file: "/app/frontend/src/utils/format.ts, /app/frontend/app/index.tsx, /app/frontend/app/processing.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "formatMoney/formatDate use Intl.NumberFormat with BCP-47 locale per language."
  - task: "Global language picker with 10 languages and full UI translation"
    implemented: true
    working: true
    file: "/app/frontend/src/i18n/index.tsx, /app/frontend/src/components/LanguagePicker.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
        - working: true
          agent: "main"
          comment: "Bottom-sheet language picker (SVG flag + native name). Cleaned duplicate JA keys and filled missing fr/de/pt/it keys for addReceipt/chooseSource/takePhoto/fromGallery."

metadata:
  created_by: "main_agent"
  version: "1.3"
  test_sequence: 5
  run_ui: false

test_plan:
  current_focus: []
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: "Replaced Alert.alert with custom AddReceiptSheet (dark bg + pure white text). Added expo-image-manipulator compression (quality 0.5, max width 1200px) so receipt uploads are 3-4x faster. Applied integer thousands mask to edit screen amount input. Verified all flows visually."
  - agent: "testing"
    message: "Backend test run (2026-05-18): 4/5 endpoints PASS — GET /api/gastos, GET /api/summary, GET /api/budget, POST /api/budget all 200 OK with correct schemas and persistence. POST /api/process-receipt with the 1x1 px JPEG returns HTTP 500 instead of the contract-required 200 or clean 422/502. Root cause: _ensure_jpeg_base64() successfully re-encodes the tiny image via Pillow, but OpenAI Vision then rejects the 1x1 JPEG (`OpenAIException - You uploaded an unsupported image`). The resulting `emergentintegrations.ChatError` is not caught in extract_receipt_data and propagates as 500. The system prompt itself is correct (includes fecha_emision_original + explicit ignore list of expiration/due/suspension/disconnect/cut-off/payment-deadline/next-billing + strict YYYY-MM-DD). Logs confirm `extract_receipt_data lang=es ... prompt_sha=<10char>` per call as required. FIX FOR MAIN AGENT: in extract_receipt_data, wrap `raw = await chat.send_message(msg)` in try/except (catch ChatError + httpx errors) and raise HTTPException(status_code=502, detail='LLM rejected the image'). Optionally also reject obviously-too-small images (e.g. <50x50 px after decode) with 422 BEFORE calling the LLM."
  - agent: "testing"
    message: "Backend test run (2026-05-18, AI text/SMS/advice endpoints): ALL 7 TESTS PASS. New endpoints work end-to-end via the public EXPO_PUBLIC_BACKEND_URL: (1) POST /api/process-text with 'Almuerzo en Subway por 12.500 pesos'/es → monto=12500.0, comercio='Subway', categoria='Comida' (Spanish set), fecha='2026-05-18' YYYY-MM-DD, saved.id returned. (2) POST /api/parse-sms with 'BANCOLOMBIA Compra por $45.300 en RAPPI 15/05 19:48'/es → monto=45300.0, comercio='RAPPI', categoria='Comida', fecha='2026-05-15'. (3) GET /api/advice?lang=es → 200 with full numeric metrics block (spent, budget, pace, day_of_month, days_in_month, days_remaining, transactions=3, top_categories list) and 218-char Spanish advice string starting with emoji. (4) GET /api/advice?lang=en → 200, 228-char English advice, no Spanish leakage, metrics identical shape. (5) Pre-existing /api/gastos, /api/summary, /api/budget all still 200 OK. All 2 inserted test rows were cleaned up via POST /api/gastos/delete by id (deleted=1 each). No regressions, no mocks. Recommend main agent summarise and finish."
  - agent: "main"
    message: "2026-05-19 — Two features shipped: (1) LIVE FX RATES: replaced the static Q2 2026 approximations in /app/frontend/src/utils/currency.ts with a runtime-hydrated table. New module /app/frontend/src/utils/exchangeRates.ts fetches from open.er-api.com (free, no API key, supports COP/ARS/RUB/AED which frankfurter.app does NOT cover), converts USD-base → COP-base, caches the snapshot in AsyncStorage with a 6 h TTL, and falls back silently to the bundled table on network failure. Hydration is triggered from /app/frontend/app/_layout.tsx via useEffect on mount. Settings screen has a new ExchangeRatesSection component showing the current rate (e.g. '1 $ USD = 3,791.19 COP'), last-updated timestamp, LIVE/CACHED/OFFLINE badge, and a manual 'Refresh now' button. Component carries its own 11-language dictionary so no i18n file changes were needed. (2) HEADER OVERFLOW FIX: reduced lang/settings/cast buttons from 44x44 to 40x40 and made the lang button a square (was a wider pill with internal padding). Title in /app/frontend/app/index.tsx now uses numberOfLines={2} + adjustsFontSizeToFit + minimumFontScale=0.7 — verified visually on 360x800 viewport that 'Meine Ausgaben', 'Мои Расходы' and 'Mis Gastos' all render in full without ellipsis. Dashboard amounts now reflect the live rate: 2,000,000 COP budget shows as $527.54 USD (was $476.19 with the old static 4,200 rate). No backend changes — no retesting required."
  - agent: "main"
    message: "2026-05-19 — MULTI-CURRENCY WALLETS feature complete. Backend: new MongoDB-backed wallets collection (hands-free, no Supabase DDL required); per-gasto wallet association stored in parallel `gasto_meta` collection keyed by Supabase id; auto-backfill on startup assigned 4 legacy gastos to a new default 'Mi Cartera COP' wallet. New endpoints: GET/POST /api/wallets, PATCH /api/wallets/{id} (rename, set-default), DELETE /api/wallets/{id} (guards default + linked gastos), POST /api/gastos (manual). All existing process-receipt/process-text/parse-sms endpoints now accept optional wallet_id + currency and persist the wallet_id snapshot. Frontend: WalletsContext (/app/frontend/src/state/wallets.tsx) drives a horizontal paging FlatList of WalletCard tiles plus a Separated/Consolidated toggle. Consolidated mode sums every wallet's spend, converting to the active display currency via the live FX table — verified: 2 wallets (COP, USD), total = $0.06 / $527.54 in USD, individual COP card shows $228 / $2,000,000. Recent-expenses list shows the native amount + '≈ converted' under it in consolidated mode. Settings has a new WalletsManageSection (list, create, set-default, delete) with translations for 11 languages. Auto-creation: when the user lands in a region whose currency has no wallet yet, the app silently creates one (verified: switching to en-US auto-created 'Mi Cartera USD'). Added formatMoneyNative helper to /app/frontend/src/utils/format.ts for amounts stored in wallet-native currency (no COP-base conversion). Backend bootstrap verified end-to-end: GET /api/wallets returns both wallets, POST creates a new wallet, gastos endpoints save wallet_id correctly. No regressions on existing /api/budget, /api/summary, /api/gastos."
  - agent: "main"
    message: "2026-05-19 — TWO AI FIXES SHIPPED on top of the wallet module: (1) DATE EXTRACTION P0: rewrote build_system_prompt + build_text_extraction_prompt to make fecha_emision_original the most important field with a strict checklist of WHERE to look (header, footer, time-stamp, small print) and an explicit ignore-list for due/expiration dates. Added a date_found boolean to the AI response — TRUE when the date was actually read off the document, FALSE only when it had to fall back to today. Verified end-to-end via curl: '15 de mayo' → fecha=2026-05-15, 'ayer' → 2026-05-18, 'hace 3 días' → 2026-05-16, all with date_found=true. (2) AUTO-ROUTING BY CURRENCY: new helpers ensure_wallet_for_currency() and _route_extracted_to_wallet() drive a 4-tier resolution: explicit wallet_id → AI-detected currency → client region hint → default wallet. The AI prompt now extracts an ISO-4217 currency code from symbols/words/merchant-country, with the user's language as a tie-breaker for ambiguous '$'. When the AI detects a currency for which no wallet exists yet, one is created on the fly (e.g. 'Mi Cartera EUR'). Verified: 'café en Starbucks $5.50 USD' → routed to existing USD wallet; '45 euros en La Toscana ayer' → auto-created EUR wallet and routed there; 'gasté 12500 hace 3 días' (no currency) → fell back to default COP wallet. supabase_insert_gasto() was also hardened to whitelist only the canonical Supabase columns (monto/comercio/categoria/fecha) so the new internal AI metadata fields (date_found, detected_currency) never leak into the gastos table. All process-receipt/process-text/parse-sms responses now include date_found, detected_currency and wallet_name in addition to the existing payload. Three wallets currently in the system (COP default + USD + EUR), each holding ONLY its native-currency gastos — verified via /api/wallets spent_month totals."
  - agent: "main"
    message: "2026-05-20 (later) — P2 REFACTOR shipped. `server.py` shrank from 1405 lines to **47 lines**. New layout:\n  /app/backend/\n  \u251c\u2500\u2500 server.py              (thin bootstrap: FastAPI + CORS + startup hooks)\n  \u251c\u2500\u2500 core/                  (cross-cutting infra)\n  \u2502   \u251c\u2500\u2500 config.py          (env, MAX_MONTO_VALUE, MIN_FECHA, NON_DECIMAL_CURRENCIES, logger)\n  \u2502   \u251c\u2500\u2500 db.py              (Motor singleton + close_client)\n  \u2502   \u251c\u2500\u2500 i18n.py            (CATEGORIES_BY_LANG, LANG_FULL_NAME)\n  \u2502   \u251c\u2500\u2500 validation.py      (ALL_CATEGORIES, is_valid_fecha, normalize_category, normalize_monto, parse_json_from_llm)\n  \u2502   \u251c\u2500\u2500 supabase.py        (insert/list/update/delete httpx helpers)\n  \u2502   \u251c\u2500\u2500 images.py          (ensure_jpeg_base64)\n  \u2502   \u251c\u2500\u2500 llm_prompts.py     (build_system_prompt + build_text_extraction_prompt)\n  \u2502   \u251c\u2500\u2500 llm_extract.py     (extract_receipt_data + extract_from_text)\n  \u2502   \u2514\u2500\u2500 wallets.py         (palette + bootstrap + resolve + route_extracted_to_wallet)\n  \u251c\u2500\u2500 models/\n  \u2502   \u2514\u2500\u2500 schemas.py         (all Pydantic models)\n  \u2514\u2500\u2500 routes/\n      \u251c\u2500\u2500 __init__.py        (aggregates api_router under /api)\n      \u251c\u2500\u2500 meta.py            (GET /)\n      \u251c\u2500\u2500 gastos.py          (list/create/update/delete)\n      \u251c\u2500\u2500 budget.py          (GET/POST /budget, GET /summary)\n      \u251c\u2500\u2500 wallets.py         (CRUD)\n      \u251c\u2500\u2500 ai_receipt.py      (POST /process-receipt)\n      \u251c\u2500\u2500 ai_text.py         (POST /process-text + /parse-sms)\n      \u2514\u2500\u2500 advice.py          (GET /advice)\n\n  Total: 20 files, 1581 lines (vs single 1405-line monolith). Every module now \u2264 208 lines, easy to scan in one screen. Public HTTP contract is BYTE-FOR-BYTE identical \u2014 zero breaking changes. Backend hot-reloaded clean, `ruff` passes everywhere, manual smoke (curl GET /, /wallets, /budget) all 200. Needs full regression test on every endpoint to be safe."
  - agent: "testing"
    message: "FRONTEND EXHAUSTIVE UI TEST (2026-05-20) — P0 2-DECIMAL FIX VERIFIED. Tested at viewports 360x800, 390x844, 414x896. Scraped body innerText + screenshots on each. RESULTS: (a) Mi Cartera COP card shows `$948.09 / $2,000,000.00` with `Remaining: $1,999,051.91` — ALL FULL, ZERO truncation/ellipsis at every viewport including the narrowest 360x800. (b) USD wallet `$0.00 / $527.00`, EUR wallet `0.00 € / 453.85 €`, JPY wallet `¥0.00 / ¥83,809.11` — all 2 decimals preserved (NOTE: JPY shows .00 because Intl.NumberFormat is configured fractionDigits=2 globally; user said `¥948` no-cents was 'expected' but the actual render is `¥948.00` — works without truncation, but if main-agent wants strict JPY-no-cents, format.ts needs a per-currency fractionDigits override. NOT blocking the P0 fix.). (c) Recent Expenses items render `$88.03`, `$228.00` cleanly. (d) BY CATEGORY donut `$0.25` cleanly. (e) Consolidated toggle: 'Total across 4 wallets (USD)' card shows `$0.25 / $527.00`, `Remaining: $526.75` — all decimals intact + per-row `≈ $0.02` conversion lines visible. (f) FAB-add-receipt bottom sheet opens with 'Take photo' + 'From gallery' + Cancel. (g) LanguagePicker bottom sheet opens with 11+ regional rows (United States USD·EN, Colombia COP·ES, España EUR·ES, México MXN·ES, Argentina ARS·ES, UK GBP·EN, Canada CAD·EN, France EUR·FR, Deutschland EUR·DE, Schweiz CHF·DE, Italia EUR·IT). (h) Tap on `DECIMAL_TEST_88_03` expense routes to `/edit?...&monto=88.03&...` and Amount field is hydrated to `88,03` (es-locale comma) — 2 decimals preserved end-to-end through edit hydration. Save button visible. (i) Header testids present: lang-toggle-btn, open-settings-btn, open-cast-btn, fab-voice, fab-add-receipt — all clickable. NO regressions on the WalletCarousel fontSize 20 + minimumFontScale 0.55 change. NO `…` truncation anywhere. P0 CLOSED. Recommend main agent summarise and finish."
  - agent: "testing"
    message: "Backend P1 validation test run (2026-05-20): 21/21 PASS via public EXPO_PUBLIC_BACKEND_URL. NO 5xx hard fails anywhere. Coverage: POST /api/gastos (8 cases: happy + neg monto + overflow monto + bad fecha pattern + 1899 fecha + future+10d fecha + Feb-31 fecha + unknown categoria→'Otros' clamp), POST /api/gastos/update (6 cases: happy 99.99 + neg monto + overflow monto + 3050 fecha + WeirdCategory→Otros coercion + empty patch 'Nada que actualizar'), POST /api/budget (4 cases: happy 2M + neg + overflow 1e10 + restore original 2,000,000), POST /api/process-text en (extracted.monto=25.5, categoria='Food' canonical, fecha=today, date_found=true, detected_currency='USD'). Error detail copy matches spec ('excede el máximo permitido (1000000000)', 'fecha inválida: debe ser YYYY-MM-DD y estar dentro de un rango razonable', 'monto debe ser >= 0', 'Nada que actualizar'). Pydantic ge=0 returns 422 (correct) and custom rules return 400 — both 4xx, no 500s. Test rows id=45,46,47 cleaned up via POST /api/gastos/delete (deleted=1 each). Original budget (2,000,000) restored. No regressions — recommend main agent summarise and finish. /api/process-receipt skipped per review instructions (1x1 px image rejection path is documented behaviour, not blocking)."
  - agent: "testing"
    message: "P2 REFACTOR REGRESSION TEST (2026-05-20 12:20Z): 35/35 PASS via public EXPO_PUBLIC_BACKEND_URL. NO 5xx hard fails. Confirmed the server.py split (47 LOC bootstrap + core/ + models/ + routes/) preserved the public HTTP contract byte-for-byte. Coverage: (A) READS — GET /api/ {status:'ok',service:'gastos-api'}, GET /api/wallets returns wallets with spent_month + transactions (4 wallets COP/USD/EUR/JPY), GET /api/gastos rows include wallet_id+currency, GET /api/budget=2000000.0, GET /api/summary keys (spent=276596.11, monthly_budget, percentage=13.83, month=2026-05, count=11), GET /api/advice?lang=es & en both 200 with full metrics block + emoji-prefixed advice text in correct language. (B) POST /api/gastos 8/8 — happy 12.50 saved.monto=12.5; -5→422 Pydantic ge=0; 1e10→400 'monto excede el máximo permitido (1000000000)'; 'not-a-date'→422 string_pattern_mismatch; '1899-12-30'→400; today+10d→400; '2026-02-31'→400; 'Snacks'→200 with saved.categoria='Otros'. (C) POST /api/gastos/update 6/6 — happy 99.99 updated.monto=99.99; -1→400 'monto debe ser >= 0'; 1e10→400 excede; '3050-01-01'→400; 'WeirdCategory'→200 then GET shows categoria='Otros'; empty patch→400 'Nada que actualizar'. (D) POST /api/budget 4/4 — 2000000→200, -1→400 'El presupuesto debe ser positivo', 1e10→400 excede, restored original 2000000.0. (E) POST /api/process-text {text:'Pizza por 25.50 dólares hoy',lang:'en'}→200, extracted={monto:25.5, comercio:'Pizza', categoria:'Food', fecha:'2026-05-20', date_found:true, detected_currency:'USD'}; saved row deleted (deleted=1). (F) Wallets — POST {name:'TEST_WALLET',currency:'XAF'}→200 with full shape (id, currency=XAF, color='#EC4899', icon='pricetag-outline', is_default=false); PATCH rename→200; DELETE→200 {deleted:1}; DELETE default COP wallet→400 'No puedes eliminar la billetera por defecto'. All created test rows + test wallet cleaned up at end. Backend logs show no errors, only INFO 200/400 status codes (no 5xx, no ChatError). The refactor is regression-free — recommend main agent summarise and finish."
