interface ConsoleMessageBase {
  /** 訊息的種類，決定樣式：`echo`（使用者輸入的指令）、`log`、`warn`、`error`；其他種類以基本樣式呈現 */
  type: string;
}

/** 以純文字呈現的訊息；內容來源不需要可信 */
interface ConsoleTextMessage extends ConsoleMessageBase {
  text: string;
}

/** 以 HTML 呈現的訊息；內容必須來自可信來源或先經過消毒 */
interface ConsoleHtmlMessage extends ConsoleMessageBase {
  html: string;
}

/** Console 面板上的一則訊息 */
export type ConsoleMessage = ConsoleTextMessage | ConsoleHtmlMessage;
