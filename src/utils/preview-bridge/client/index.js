/*
 * 預覽頁內的橋接腳本：主站以 WebContainer 的 setPreviewScript 注入每個預覽頁（不論是哪個指令啟動的 server），
 * 把 console 與未捕捉的錯誤以 postMessage 傳回主站，並執行主站送來的指令。
 * 這個檔案不會被主站執行，只會以文字（?raw）交給 WebContainer，所以不能 import 任何東西；
 * 主站的來源由 createPreviewBridgeScript 替換下面的佔位字串寫入。
 */
/* eslint-disable no-console -- 這支腳本的工作就是接管 console */
(() => {
  const host = parent;
  const parentOrigin = '__CODE_IMMEDIATE_PARENT_ORIGIN__';

  // 來源沒有被寫入（不是經由主站注入的），或使用者直接開預覽網址時沒有主站可以傳
  if (!/^https?:\/\//u.test(parentOrigin) || host === globalThis) return;

  // 頁面的程式可能宣告同名的全域變數（例如 const Event = {…}），之後的 instanceof 會丟錯；也可能包裝或模擬 fetch。
  // 所以趁頁面的程式執行前先存下來
  const NativeError = Error;
  const NativeEvent = Event;
  const NativeElement = Element;
  const NativeScriptElement = HTMLScriptElement;
  const nativeFetch = fetch;
  const nativeSetTimeout = setTimeout;
  const SOURCE = 'code-immediate-preview';
  const HOST_SOURCE = 'code-immediate-host';
  const LEVELS = ['log', 'info', 'warn', 'error', 'debug'];
  const VITE_PREFIX = '[vite]';
  /** Vite 重啟（例如改了 vite.config.ts）時以 console.log 印出的訊息開頭；重啟完它會自己重新載入頁面 */
  const VITE_CONNECTION_LOST = '[vite] server connection lost.';
  /** Vue 熱更新失敗時以 console.warn 印出的訊息；錯誤被 Vue 接住，不會觸發 error 事件 */
  const VUE_HMR_FAILURE = '[HMR] Something went wrong during Vue component hot-reload. Full reload required.';
  /** Vite client 熱更新失敗時以 console.error 印出的訊息，後面接著檔案的路徑 */
  const VITE_UPDATE_FAILED = 'Failed to reload ';
  /** Vite client 處理完一個檔案的熱更新時以 console.debug 印出的訊息，後面接著檔案的路徑；載入失敗的檔案也會印 */
  const VITE_UPDATED = 'hot updated: ';
  /** 樣式檔的路徑，包含 .vue 裡的 style（結尾是 lang.css）；與 Vite 的 CSS_LANGS_RE 相同 */
  const STYLE_PATH = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/u;
  /** 錯誤訊息裡的程式碼片段，例如「1  |  const a = ;」與標示位置的「   |  ^」；與 Vite 的遮罩拿掉的相同 */
  const CODE_FRAME = /^(?:>?\s*\d+\s+\|.*|\s+\|\s*\^.*)$/u;
  /** 模組抓不到時的錯誤訊息，各瀏覽器不同：檔案或它引入的檔案編譯不過，原因由 Vite 另外通知 */
  const FETCH_FAILURE =
    /^(?:Failed to fetch|error loading dynamically imported module|Importing a module script failed|NetworkError|Load failed)/u;
  /** Vite 的錯誤遮罩；熱更新接得上時 Vite 會自己拿掉它 */
  const VITE_ERROR_OVERLAY = 'vite-error-overlay';
  /** Vite 注入頁面的 client；設了 base 時路徑前面會多一段，所以只比對結尾 */
  const VITE_CLIENT_SELECTOR = 'script[type="module"][src$="/@vite/client"]';
  /** 熱更新失敗的檔案，以及失敗時的 updateCount */
  const failedUpdates = new Map();
  /**
   * 執行到一半丟錯過的檔案。模組一開始執行，Vite 就清掉它先前登記的熱更新處理函式，丟錯後來不及重新登記；
   * 之後改對時 Vite 照樣印「hot updated」，畫面卻沒有更新，所以要由主站重新載入。
   * 刻意不移除：分不出畫面換掉舊的內容了沒有，太早移除會停在舊畫面；重新載入後自然清空。
   */
  const thrownFiles = new Set();
  /** Vite 剛印出的熱更新失敗原因（包成物件，因為使用者可能丟出 undefined）；接著印的「Failed to reload」才有檔案路徑 */
  let printedFailure = null;
  /** 每個檔案先前出現過的錯誤，用來分辨確認時冒出來的是同一個，還是使用者沒看過的新錯誤；同一個檔案可能有好幾個 */
  const shownErrors = new Map();
  /** 這一次熱更新或確認裡，每個檔案出現的錯誤；下一次開始時才取代 shownErrors 裡同一個檔案的 */
  const currentErrors = new Map();
  /** 確認結束後再等多久：Vite 以 WebSocket 通知錯誤，可能比檔案的回應晚到 */
  const OVERLAY_GRACE = 200;
  /** 安靜確認的時間上限：檔案可能一直載入不完，不能因此收掉之後真的錯誤 */
  const QUIET_LIMIT = 1000;
  /**
   * 最近一次熱更新之後，Vite 送來過錯誤的檔案（硬碟上的絕對路徑，不知道是哪個檔案時是空字串）。
   * .vue 的 script 編譯不過時，Vite 只送錯誤、不送更新，也不印「Failed to reload」，所以不在 failedUpdates 裡。
   */
  const erroredFiles = new Set();
  /** Vite 送來第幾次熱更新；同一次可能包含多個檔案 */
  let updateCount = 0;
  /** 這一次熱更新裡，頁面處理過的檔案；頁面沒有載入的檔案會被 Vite 略過，不在裡面 */
  let handledFiles = [];
  /** 這一次熱更新裡，Vite 送來的更新；頁面不一定都處理 */
  let sentUpdates = [];
  /** 這一次熱更新或確認裡，有沒有使用者沒看過的錯誤 */
  let hasNewError = false;
  /**
   * 還有幾則後續的更新沒到。React 的元件檔改了匯出時接不下更新，會請 Vite 再送一則給引入它的檔案（invalidate），
   * 所以存一次檔會分成好幾則，到齊後才一起判斷；一直沒來的話，由下一次熱更新重新算起。
   */
  let pendingFollowUps = 0;
  /** 熱更新是否還沒處理完；這時的錯誤可能是它造成的 */
  let isUpdating = false;
  /** 熱更新開始時有沒有錯誤遮罩；Vite 收到任何更新都會先清掉遮罩 */
  let hadOverlay = false;
  /**
   * 遮罩是否被沒有更新到任何腳本的熱更新清掉；壞的檔案還沒恢復，再出錯時要照常顯示。
   * 有腳本更新成功時，分不出壞的檔案還有沒有人用，一律當成沒有，所以仍有人用的也不會再顯示同一個錯誤，直到改對為止。
   */
  let isClearedEarly = false;
  /** 正在進行的安靜確認：開始時不該有錯誤遮罩，所以期間又冒出來的同一個錯誤是確認造成的，要收掉 */
  let quietCheck = null;
  /** 最近一次在 Console 顯示過的、檔案執行不了的原因；仍壞著時每次寫入都會確認，不重複顯示 */
  let shownReasons = new Set();
  /** 是否監聽到 Vite 的熱更新，由它決定何時忘記 failedUpdates；監聽不到時改看錯誤遮罩還在不在 */
  let isWatchingUpdates = false;
  /**
   * 瀏覽器在 ResizeObserver 的回呼又改變尺寸時發出的通知：只是延到下一個畫格處理，頁面沒有壞。
   * 後半段的文字各版本不同，所以只比對開頭。
   */
  const RESIZE_OBSERVER_NOTICE = 'ResizeObserver loop';
  /** 不是使用者加在事件上的欄位：瀏覽器的 isTrusted，以及 Vue 執行處理函式時加上的欄位 */
  const BUILTIN_EVENT_KEYS = new Set(['isTrusted', '_vts', '_stopped', 'stopImmediatePropagation']);
  /** 物件展開的層數上限；再深的以 {…} 帶過 */
  const MAX_DEPTH = 4;
  /** 值只會放在標籤之間、不會進屬性，所以引號不必跳脫 */
  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

  /**
   * postMessage 只能傳可複製的資料，而 console 什麼都能印，所以一律先轉成文字。
   * 這段在使用者呼叫 console 的當下執行，任何值都不能讓它丟錯；
   * 連型別都讀不到的值（例如已撤銷的 Proxy）以固定文字呈現。
   */
  function format(value) {
    try {
      return String(toText(value));
    } catch {
      return '[unprintable]';
    }
  }

  function toText(value) {
    if (value instanceof NativeError) {
      return value.stack || `${value.name}: ${value.message}`;
    }

    if (isPlainEvent(value)) {
      return `${value.constructor?.name || 'Event'} {type: ${JSON.stringify(value.type)}}`;
    }

    if (typeof value !== 'object' || value === null) return String(value);

    try {
      return JSON.stringify(value);
    } catch {
      // 循環參照等無法序列化的物件
      return toPlainString(value);
    }
  }

  /** String() 的退路：沒有原型的物件連 String() 都會丟錯，改以型別標記（例如 [object Object]）呈現 */
  function toPlainString(value) {
    try {
      return String(value);
    } catch {
      return Object.prototype.toString.call(value);
    }
  }

  function escapeHtml(text) {
    return String(text).replaceAll(/[&<>]/g, char => HTML_ESCAPES[char]);
  }

  function span(className, text) {
    return `<span class="${className}">${escapeHtml(text)}</span>`;
  }

  /** 沒有自訂欄位的 DOM Event：type、target 等都在原型上，展開只看得到 isTrusted */
  function isPlainEvent(value) {
    return value instanceof NativeEvent && Object.keys(value).every(key => BUILTIN_EVENT_KEYS.has(key));
  }

  /**
   * 不逐一展開、直接以文字呈現的物件：Error、DOM 元素、沒有自訂欄位的 DOM Event，
   * 以及 Date、RegExp、Map、URL 這類沒有可列舉自有屬性的內建物件（照一般物件展開只會得到 {}）。
   * 其他物件回傳 null，交給 highlight 展開。
   */
  function describeOpaque(value) {
    if (value instanceof NativeError) return escapeHtml(format(value));

    if (value instanceof NativeElement) return escapeHtml(value.outerHTML);

    if (isPlainEvent(value)) return span('def', format(value));

    const tag = Object.prototype.toString.call(value);
    const isBuiltin = !Array.isArray(value) && tag !== '[object Object]' && Object.keys(value).length === 0;

    return isBuiltin ? span('def', String(value)) : null;
  }

  /**
   * 把值轉成語法上色的 HTML；只會產生帶 class 的 span，其餘內容一律跳脫。
   * 主站仍會再消毒一次：預覽頁跑的是使用者的程式，這裡的輸出對主站來說不可信。
   *
   * @param value 要呈現的值
   * @param depth 目前展開到第幾層
   * @param ancestors 目前展開路徑上的物件，用來認出循環參照
   */
  function highlight(value, depth = 0, ancestors = []) {
    if (value === null || value === undefined || typeof value === 'boolean') return span('atom', value);

    if (typeof value === 'number' || typeof value === 'bigint') return span('number', value);
    // 最外層的字串是訊息本身，物件裡的字串才加引號
    if (typeof value === 'string') return span('string', depth === 0 ? value : JSON.stringify(value));

    if (typeof value === 'symbol') return span('atom', value.toString());

    if (typeof value === 'function') return span('def', `ƒ ${value.name || 'anonymous'}()`);

    const opaque = describeOpaque(value);

    if (opaque !== null) return opaque;

    if (ancestors.includes(value)) return span('atom', '[Circular]');

    const isList = Array.isArray(value);

    if (depth >= MAX_DEPTH) return isList ? '[…]' : '{…}';

    const path = [...ancestors, value];

    if (isList) return `[${value.map(item => highlight(item, depth + 1, path)).join(', ')}]`;

    const indent = '  '.repeat(depth + 1);
    const lines = Object.entries(value).map(([key, item]) => {
      const label = span('key', `${key}:`);

      return `${indent}${label} ${highlight(item, depth + 1, path)}`;
    });

    return lines.length > 0 ? `{\n${lines.join(',\n')}\n${'  '.repeat(depth)}}` : '{}';
  }

  function toHtml(value) {
    try {
      return highlight(value);
    } catch {
      // getter 丟錯之類的情況；橋接失敗不能影響使用者的頁面
      return escapeHtml(format(value));
    }
  }

  /** html 只有 console 的輸出才附；沒附的（指令原文、未捕捉的錯誤）主站以純文字呈現 message */
  function send(type, message, html) {
    try {
      // 指定目標來源：預覽頁被別的網站嵌入時，內容不會送到那個網站
      host.postMessage({ source: SOURCE, type, message, html }, parentOrigin);
    } catch {
      // 橋接失敗不能影響使用者的頁面
    }
  }

  /**
   * Vite client 的連線與 HMR 狀態（`[vite] connecting...`、`[vite] hot updated: …`）：每次載入、存檔與重啟都會印，
   * 對使用者是雜訊，只留在預覽頁自己的 console。Vite 的 error、warn 仍會傳，那些是使用者需要知道的。
   * 斷線的那一則以 console.log 印，其餘例行的狀態以 console.debug 印；其他以 [vite] 開頭的可能是使用者自己印的，
   * 或是 Vite 的設定建議，不略過。
   */
  function isViteStatus(level, [first]) {
    if (typeof first !== 'string') return false;

    if (level === 'log') return first.startsWith(VITE_CONNECTION_LOST);

    return level === 'debug' && (first === VITE_PREFIX || first.startsWith(`${VITE_PREFIX} `));
  }

  /** 告訴主站頁面出過錯：畫面可能已經損壞，熱更新接不回去，由主站在下一次寫入檔案後重新載入 */
  function reportCrash() {
    send('crash', '');
  }

  /** 記下熱更新失敗的檔案；頁面沒有壞，改對那個檔案後熱更新通常接得回來 */
  function trackFailedUpdate([prefix, text]) {
    if (prefix !== VITE_PREFIX || typeof text !== 'string' || !text.startsWith(VITE_UPDATE_FAILED)) return;

    // 完整的訊息：Failed to reload /src/App.vue. This could be due to syntax errors or importing non-existent modules. (see errors above)
    const [path] = text.slice(VITE_UPDATE_FAILED.length).split('. This could be', 1);

    failedUpdates.set(path, updateCount);

    // 不等確認時才判斷：使用者可能在確認前就改對了
    if (printedFailure && isThrown(path, printedFailure.reason)) thrownFiles.add(path);

    printedFailure = null;
    void watchUpdates();
  }

  /** 記下這一次熱更新處理過的檔案 */
  function trackHandledFile([prefix, text]) {
    if (!isWatchingUpdates || prefix !== VITE_PREFIX || typeof text !== 'string' || !text.startsWith(VITE_UPDATED)) {
      return;
    }

    // 完整的訊息：hot updated: /src/App.vue
    // 由引入它的檔案以 import.meta.hot.accept 接手時，via 前面是重新載入的檔案，後面是接手的檔案：hot updated: /src/utils.ts via /src/main.ts
    const [path] = text.slice(VITE_UPDATED.length).split(' via ', 1);

    handledFiles.push(path);
  }

  /**
   * 一次熱更新結束後，忘記更早的失敗：再失敗的會重新記下來，沒有的多半是恢復了，或壞的檔案沒有人用了。
   * 仍壞著的也可能被忘記，這時不會自動恢復：更新的是不相干的檔案，或壞的檔案編譯不過而不在 Vite 的更新清單裡。
   * 下面幾種更新不代表其他檔案恢復了，只忘記更新到的檔案自己的失敗：
   * - 只有樣式：Tailwind 這類工具在任何檔案寫入後都會更新樣式。
   * - 有檔案被略過：改對的檔案同時被正常的元件與沒載入成功過的元件引入時，Vite 只更新前者。
   *   被略過的樣式不算：Tailwind 每次都會更新還沒進入的頁面的樣式，算進來就永遠忘不掉。
   * - 後續的更新還沒到齊：略過的檔案可能在後面。
   * 執行時丟錯過的檔案例外：更新到它也不代表恢復了，重新記下來，留給確認的步驟重新載入。
   */
  function forgetEarlierFailures() {
    const isScript = file => !STYLE_PATH.test(file);
    const handledScripts = handledFiles.filter(isScript);
    const sentScripts = sentUpdates.filter(({ type, acceptedPath }) => type === 'js-update' && isScript(acceptedPath));
    const isSkipped = handledScripts.length < sentScripts.length;
    const isStyleOnly = handledScripts.length === 0;
    const isRecovered = pendingFollowUps === 0 && !isSkipped && !isStyleOnly;

    isUpdating = false;
    isClearedEarly = isStyleOnly && (hadOverlay || isClearedEarly);

    for (const [file, failedAt] of failedUpdates) {
      if (failedAt < updateCount && (isRecovered || handledFiles.includes(file))) {
        failedUpdates.delete(file);
      }
    }

    // 不論先前的失敗是否已經忘記（例如先更新了別的檔案，或刪除後重建），更新到丟錯過的檔案都要確認
    for (const file of handledFiles) {
      if (thrownFiles.has(file)) {
        failedUpdates.set(file, updateCount);
      }
    }

    // 都恢復了，之後再犯同一個錯誤時要重新顯示原因
    if (failedUpdates.size === 0) {
      shownReasons = new Set();
    }
  }

  /**
   * 記下出現的錯誤。要比對整段訊息：React 的語法錯誤沒有位置，第一行也都一樣，原因寫在後面幾行。
   * Vite 的遮罩會拿掉訊息裡的程式碼片段，事件送來的則沒有，所以先濾掉再比。
   *
   * @param location 與遮罩顯示的相同：/src/Foo.vue:1:14，沒有位置時只有路徑
   */
  function trackError(location, message) {
    const file = location.replace(/:\d+:\d+$/u, '');
    const lines = message.split('\n').filter(line => !CODE_FRAME.test(line));
    const text = `${location}\n${lines.join('\n').trim()}`;

    if (!shownErrors.get(file)?.has(text)) {
      hasNewError = true;
    }

    currentErrors.set(file, new Set([...(currentErrors.get(file) ?? []), text]));
  }

  /** Vite 以 vite:error 事件送來的錯誤；路徑與位置的取法和 Vite 的遮罩相同 */
  function trackViteError({ id, loc, message = '' }) {
    const [file] = (loc?.file || id || 'unknown file').split('?', 1);
    const fileOnly = id ? file : '';

    trackError(loc ? `${file}:${loc.line}:${loc.column}` : fileOnly, message);
  }

  /** 開始監聽前就顯示的錯誤：第一次失敗時，遮罩可能已經在了，只能從它的內容讀 */
  function trackOverlay() {
    const root = document.querySelector(VITE_ERROR_OVERLAY)?.shadowRoot;

    if (!root) return;

    trackError(root.querySelector('.file')?.textContent ?? '', root.querySelector('.message-body')?.textContent ?? '');
  }

  /** 新的一次熱更新或確認開始：先前出現的錯誤都算看過了 */
  function startErrorRound() {
    for (const [file, errors] of currentErrors) {
      shownErrors.set(file, errors);
    }

    currentErrors.clear();
    hasNewError = false;
  }

  /** 專案在 Vite 設定的 base，不含結尾的斜線；沒設或找不到 client 時是空字串 */
  function getBase() {
    const client = document.querySelector(VITE_CLIENT_SELECTOR);

    return client ? new URL(client.src).pathname.replace(/\/@vite\/client$/u, '') : '';
  }

  /**
   * 數 Vite 送來幾次熱更新，用來分辨失敗是這一次還是更早的。收到不代表套用了：
   * 頁面沒有載入的檔案，Vite 會略過它，也不印任何訊息，所以等整次更新處理完才決定要不要忘記先前的失敗。
   * 不以錯誤遮罩判斷，因為使用者可以自己關掉它，專案也可以停用它。
   */
  async function watchUpdates() {
    const client = document.querySelector(VITE_CLIENT_SELECTOR);

    if (isWatchingUpdates || !client) return;

    isWatchingUpdates = true;

    try {
      const { createHotContext } = await import(client.src);
      const hot = createHotContext(SOURCE);

      hot.on('vite:beforeUpdate', ({ updates }) => {
        isUpdating = true;
        hadOverlay = Boolean(document.querySelector(VITE_ERROR_OVERLAY));
        quietCheck = null;

        if (pendingFollowUps > 0 && updates.some(({ firstInvalidatedBy }) => firstInvalidatedBy)) {
          pendingFollowUps -= 1;
          sentUpdates = [...sentUpdates, ...updates];

          return;
        }

        // 新的一次熱更新；上一次的後續更新若一直沒來，也不再等
        updateCount += 1;
        handledFiles = [];
        sentUpdates = updates;
        pendingFollowUps = 0;
        erroredFiles.clear();
        startErrorRound();
      });
      hot.on('vite:invalidate', () => {
        pendingFollowUps += 1;
      });
      hot.on('vite:afterUpdate', forgetEarlierFailures);
      hot.on('vite:error', ({ err }) => {
        const isQuiet = quietCheck !== null;

        trackViteError(err);
        // .vue 的 script 錯誤沒有 id，路徑只在訊息裡自成一行
        erroredFiles.add(err.id || err.loc?.file || /^\/\S.*$/mu.exec(err.message ?? '')?.[0] || '');
        // Vite 發出事件後才放上遮罩，所以等它放好再收掉。
        // 有新的錯誤就留著遮罩：好幾個檔案都壞時，放上的可能是看過的那一個，但收掉會讓使用者以為沒有錯
        nativeSetTimeout(() => {
          if (isQuiet && !hasNewError) {
            document.querySelector(VITE_ERROR_OVERLAY)?.close?.();
          }
        }, 0);
      });
      trackOverlay();
    } catch {
      isWatchingUpdates = false;
    }
  }

  /** 失敗過的檔案是否不再擋住恢復：現在載得進來，或已經不存在（不必再等它，從紀錄移除） */
  async function isSettled(path) {
    const [file, query] = path.split('?', 2);
    // import 讓 Vite 把 .json、.svg 這類檔案也轉成模組回傳；t 讓瀏覽器不沿用先前載入的結果
    const search = ['import', `t=${Date.now()}`, query].filter(Boolean).join('&');
    // Vite 訊息裡的路徑不含 base，不補上會得到 404，被當成檔案已經刪除
    const url = `${getBase()}${file}?${search}`;
    const { status, ok, headers } = await nativeFetch(url);
    // 檔案不存在時，Vite 回應 404 或退回首頁的 HTML
    const isMissing = status === 404 || (ok && !headers.get('content-type')?.includes('javascript'));

    if (isMissing) {
      failedUpdates.delete(path);

      return true;
    }

    // 引入的檔案壞了，檔案自己仍會回應 200，要實際載入才知道
    if (ok) await import(url);

    return ok;
  }

  /** 載入失敗的原因，用來比對是不是同一個；路徑裡的 t 每次載入都不同，先拿掉 */
  function describeReason(reason) {
    return format(reason instanceof NativeError ? `${reason.name}: ${reason.message}` : reason).replaceAll(
      /[?&]t=\d+/g,
      '',
    );
  }

  /** 熱更新失敗時，Vite 會先自己印出原因：console.error('[vite]', error) */
  function trackPrintedReason([prefix, reason]) {
    if (prefix !== VITE_PREFIX || (typeof reason === 'string' && reason.startsWith(VITE_UPDATE_FAILED))) return;

    printedFailure = { reason };
    shownReasons.add(describeReason(reason));
  }

  /**
   * 是不是檔案自己執行到一半丟錯。編譯不過、缺少匯出，或錯的是它引入的檔案時，它根本沒有執行，熱更新接得回來；
   * 這時的呼叫位置裡不會有它的路徑。丟出的不是 Error 時分不出來，一律當成是，頂多多重新載入一次。
   */
  function isThrown(file, reason) {
    if (!(reason instanceof NativeError)) return true;

    // 呼叫位置裡的網址是編碼過的，例如中文或含空白的檔名
    const { pathname: path } = new URL(file, location.origin);

    // 抓不到模組時的訊息帶有檔案的網址，不是呼叫位置
    return !FETCH_FAILURE.test(reason.message) && Boolean(reason.stack?.includes(path));
  }

  /** 送來過錯誤的檔案現在是否仍編譯不過；不知道是哪個檔案時當成仍是壞的，寧可多留著遮罩 */
  async function isStillBroken(file) {
    if (!file) return true;

    const [path, query] = file.split('?', 2);
    const search = ['import', `t=${Date.now()}`, query].filter(Boolean).join('&');

    try {
      const { status } = await nativeFetch(`${getBase()}/@fs${path}?${search}`);

      return status >= 500;
    } catch {
      return true;
    }
  }

  /**
   * 檔案編譯得過、但執行不了時（缺少匯出，或頂層丟錯），Vite 不知道，所以由這裡在 Console 顯示原因。
   * 遮罩若還在，上面的可能是已經修好的錯誤，確認沒有別的檔案壞著就收掉；
   * 監聽不到 Vite 的事件時例外，那時要靠遮罩判斷恢復了沒有。
   */
  async function reportReasons(results) {
    const isFetchFailure = ({ reason }) => reason instanceof NativeError && FETCH_FAILURE.test(reason.message);
    const failures = results.filter(({ status }) => status === 'rejected');
    const reasons = new Map(
      failures.filter(failure => !isFetchFailure(failure)).map(({ reason }) => [describeReason(reason), reason]),
    );
    const isCompiled = results.every(
      result => result.value || (result.status === 'rejected' && !isFetchFailure(result)),
    );

    for (const [text, reason] of reasons) {
      if (!shownReasons.has(text)) console.error(reason);
    }

    shownReasons = new Set(reasons.keys());

    const hasNewViteError = currentErrors.size > 0;

    if (reasons.size === 0 || !isCompiled || !isWatchingUpdates || hasNewViteError) return;

    const checkedCount = updateCount;

    if (!document.querySelector(VITE_ERROR_OVERLAY)) {
      // 遮罩可能已被使用者或樣式更新關掉。錯誤的通知可能比檔案的回應晚到，等過之後仍沒有才忘記，
      // 之後又出現同一個時才會照常顯示
      await new Promise(resolve => nativeSetTimeout(resolve, OVERLAY_GRACE));

      if (checkedCount === updateCount && currentErrors.size === 0) {
        shownErrors.clear();
      }

      return;
    }

    const files = [...erroredFiles];
    const brokenStates = await Promise.all(files.map(isStillBroken));

    // 等待期間又有熱更新，遮罩可能已經是新的錯誤
    if (checkedCount !== updateCount) return;

    for (const [index, file] of files.entries()) {
      if (!brokenStates[index]) erroredFiles.delete(file);
    }

    if (erroredFiles.size > 0) return;

    document.querySelector(VITE_ERROR_OVERLAY)?.close?.();
    // 錯誤都修好了，之後又出現同一個時要照常顯示
    shownErrors.clear();
  }

  /** 確認結束或太久時，不再收掉錯誤遮罩；這段期間若已開始別的確認，由它自己結束 */
  async function endQuietCheck(checks) {
    const wait = ms => new Promise(resolve => nativeSetTimeout(resolve, ms));

    await Promise.race([checks, wait(QUIET_LIMIT)]);
    await wait(OVERLAY_GRACE);

    if (quietCheck === checks) quietCheck = null;
  }

  /**
   * 熱更新失敗的原因若是引入了從沒載入成功過的檔案，改對後者時 Vite 不會通知頁面，畫面會一直停在舊的。
   * 所以檔案寫入後，確認失敗的檔案現在載不載得進來：可以就請主站重新載入頁面，
   * 仍是壞的就留著目前的畫面與狀態。
   * 載入仍壞著的檔案會讓 Vite 又顯示錯誤遮罩；原本沒有遮罩時（使用者關掉了，或壞的檔案沒有人用了）要收掉同一個錯誤，
   * 不能讓確認這件事蓋住正常的頁面。使用者沒看過的錯誤，以及被 isClearedEarly 那種更新清掉的除外，
   * 否則使用者看不出程式仍是壞的。
   */
  async function checkFailedUpdates() {
    if (failedUpdates.size === 0) return;

    const hasOverlay = Boolean(document.querySelector(VITE_ERROR_OVERLAY));

    // 監聽不到 Vite 的事件時，遮罩不在就當成已經恢復，或壞的檔案沒有人用了；這時再去載入它，會把遮罩叫回來又收不掉
    if (!isWatchingUpdates && !hasOverlay) {
      failedUpdates.clear();

      return;
    }

    // 引入的檔案仍是壞的時會 reject，等下一次寫入再確認；全部有結果才算確認結束，不留下還在載入的檔案
    const files = [...failedUpdates.keys()];
    const checks = Promise.allSettled(files.map(isSettled));

    quietCheck = hasOverlay || isClearedEarly || isUpdating ? null : checks;
    isClearedEarly = false;
    startErrorRound();
    void endQuietCheck(checks);

    const results = await checks;

    for (const [index, file] of files.entries()) {
      const { status, reason } = results[index];

      // 訊息含 fetch 的錯誤 Vite 不會印，只有這裡看得到
      if (status === 'rejected' && isThrown(file, reason)) thrownFiles.add(file);
    }

    // 確認期間可能已由熱更新恢復，或檔案都刪除了
    if (failedUpdates.size === 0) return;

    await reportReasons(results);

    if (results.every(({ value }) => value)) {
      send('stale', '');
    }
  }

  for (const level of LEVELS) {
    const original = console[level];

    console[level] = (...args) => {
      if (!isViteStatus(level, args)) {
        send(level, args.map(format).join(' '), args.map(toHtml).join(' '));
      }

      if (level === 'warn' && args[0] === VUE_HMR_FAILURE) {
        reportCrash();
      }

      trackFailedUpdate(args);

      if (level === 'error') {
        trackPrintedReason(args);
      }

      trackHandledFile(args);
      original.apply(console, args);
    };
  }

  // 新的頁面開始了：主站收到後才忘記先前的出錯。舊頁面卸載前可能還在回報，由主站自己判斷時機會誤認成新頁面的
  send('load', '');

  addEventListener('error', event => {
    const { message, error } = event;
    // 通知不帶 error；使用者丟出的值即使訊息相同也有。message 可能被使用者自己發出的事件放進任何值
    const isNotice = !error && typeof message === 'string' && message.startsWith(RESIZE_OBSERVER_NOTICE);

    send('error', message || format(error));

    if (!isNotice) {
      reportCrash();
    }
  });

  // 模組載入失敗（例如啟動時 .vue 就有編譯錯誤）：從沒載入成功過的檔案，改對後 Vite 不會通知頁面，要由主站重新載入。
  // 這種 error 事件不冒泡，只有捕獲階段收得到；不是模組的腳本與外部網站的模組不經過 Vite，重新載入也救不回來，所以不算
  addEventListener(
    'error',
    ({ target }) => {
      if (!(target instanceof NativeScriptElement) || target.type !== 'module') return;

      if (!target.src || target.src.startsWith(`${location.origin}/`)) reportCrash();
    },
    true,
  );

  addEventListener('unhandledrejection', event => {
    send('error', `Uncaught (in promise) ${format(event.reason)}`);
    reportCrash();
  });

  /**  以 { 開頭的指令會被 eval 當成程式區塊（{a:1} 得到 1），加上括號後能解析就當成物件，與瀏覽器的 console 相同 */
  function toExpression(command) {
    if (!command.trimStart().startsWith('{')) return command;

    // 結尾的分號放進括號會變成語法錯誤，先去掉；換行讓結尾的 // 註解不會吃掉右括號
    const expression = `(${command.trimEnd().replace(/;$/u, '')}\n)`;

    try {
      // eslint-disable-next-line sonarjs/code-eval -- 只檢查語法，不執行
      new Function(expression);

      return expression;
    } catch {
      return command;
    }
  }

  // Console 面板輸入的指令：在預覽頁裡執行，結果與錯誤走上面接管的 console 傳回去
  addEventListener('message', event => {
    // 只執行主站送來的指令；預覽頁自己或其他視窗的 postMessage 都不算
    if (event.source !== host || event.origin !== parentOrigin) return;

    const { source, type, value } = event.data ?? {};

    if (source !== HOST_SOURCE) return;

    if (type === 'written') {
      void checkFailedUpdates();

      return;
    }

    if (type !== 'command' || typeof value !== 'string') return;

    send('echo', value);

    try {
      // 間接呼叫 eval：在全域範圍執行，和在瀏覽器的 console 輸入一樣
      // eslint-disable-next-line no-eval -- 執行使用者在 Console 輸入的指令就是這段的工作
      console.log(globalThis.eval(toExpression(value)));
    } catch (error) {
      console.error(error);
    }
  });
})();
