/**
 * WhatsApp Business messaging. Sizes and rules are WhatsApp's, so that what the simulator takes
 * the real service takes too (INTEGRATIONS "WhatsApp").
 */

/** A PDF or a picture, with its bytes. */
export interface MediaFile {
  name: string;
  mediaType: 'application/pdf' | 'image/jpeg' | 'image/png';
  data: Uint8Array;
}

export interface Choice {
  /** Ours; it comes back when the patient taps. */
  id: string;
  title: string;
}

export interface ListRow extends Choice {
  description?: string;
}

export type OutboundContent =
  | { type: 'text'; text: string }
  | { type: 'buttons'; text: string; buttons: Choice[] }
  | { type: 'list'; text: string; action: string; rows: ListRow[] }
  | { type: 'document' | 'image'; file: MediaFile; caption?: string }
  /**
   * Wording approved beforehand, the only kind that may start a conversation. The real service is
   * sent the name, language and values; `preview` is the text they make, which it does not take.
   */
  | {
      type: 'template';
      name: string;
      language: string;
      params: string[];
      preview: string;
      buttons?: Choice[];
    };

export type InboundContent =
  | { type: 'text'; text: string }
  /** A button or list row tapped. */
  | { type: 'reply'; id: string; title: string; replyTo: string }
  | { type: 'document' | 'image'; file: MediaFile; caption?: string };

export type FailureReason = 'not_on_whatsapp' | 'window_closed' | 'other';

export type WhatsAppEvent =
  | { kind: 'message'; id: string; from: string; at: string; content: InboundContent }
  | {
      kind: 'status';
      messageId: string;
      to: string;
      at: string;
      status: 'delivered' | 'read' | 'failed';
      reason?: FailureReason;
    };

export type WhatsAppEventHandler = (event: WhatsAppEvent) => Promise<void>;

export interface OutboundMessage {
  /** `+` and the country code, as `+919876543210`. */
  to: string;
  content: OutboundContent;
}

export interface WhatsApp {
  /**
   * Resolves once WhatsApp has accepted the message, which is not yet delivery: that, reading and
   * later failure arrive as events. Rejects with `WhatsAppError` otherwise. A send whose answer was
   * lost may arrive twice if tried again.
   */
  send(message: OutboundMessage): Promise<{ id: string }>;
  /**
   * What patients send, and what became of what was sent. An event whose handler rejects is given
   * again later, and any event may be given twice, so handlers must be idempotent.
   */
  subscribe(handler: WhatsAppEventHandler): () => void;
}

export class WhatsAppError extends Error {
  override readonly name = 'WhatsAppError';
  /** `unreachable` is worth trying again; the others are not. */
  readonly reason: 'unreachable' | 'window_closed' | 'invalid';

  constructor(reason: WhatsAppError['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}

/** Free messages are allowed for this long after the patient's last one; later only templates. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export const WHATSAPP_LIMITS = {
  text: 4096,
  /** The text above buttons or a list, and a caption. */
  body: 1024,
  buttons: 3,
  buttonTitle: 20,
  listAction: 20,
  listRows: 10,
  rowTitle: 24,
  rowDescription: 72,
  choiceId: 200,
  imageBytes: 5 * 1024 * 1024,
  /** Ours: WhatsApp takes far larger documents. */
  documentBytes: 16 * 1024 * 1024,
} as const;

const within = (value: string, max: number) => value.trim().length > 0 && value.length <= max;

function choicesProblem(choices: readonly Choice[], count: number, title: number) {
  if (choices.length < 1 || choices.length > count) return `1 to ${String(count)} choices`;
  if (new Set(choices.map((choice) => choice.id)).size < choices.length) return 'repeated choice';
  const bad = choices.some(
    (choice) => !within(choice.id, WHATSAPP_LIMITS.choiceId) || !within(choice.title, title),
  );
  return bad ? `choice titles of 1 to ${String(title)} characters, each with an id` : undefined;
}

/** What WhatsApp would refuse about a message, or nothing. Never quotes the message. */
export function contentProblem(content: OutboundContent): string | undefined {
  const limits = WHATSAPP_LIMITS;
  switch (content.type) {
    case 'text':
      return within(content.text, limits.text) ? undefined : 'text empty or too long';
    case 'buttons':
      if (!within(content.text, limits.body)) return 'text empty or too long';
      return choicesProblem(content.buttons, limits.buttons, limits.buttonTitle);
    case 'list':
      if (!within(content.text, limits.body)) return 'text empty or too long';
      if (!within(content.action, limits.listAction)) return 'list button empty or too long';
      if (content.rows.some((row) => (row.description?.length ?? 0) > limits.rowDescription)) {
        return 'row description too long';
      }
      return choicesProblem(content.rows, limits.listRows, limits.rowTitle);
    case 'document':
    case 'image': {
      const image = content.type === 'image';
      if (image === (content.file.mediaType === 'application/pdf')) return 'wrong kind of file';
      const size = content.file.data.byteLength;
      if (size === 0 || size > (image ? limits.imageBytes : limits.documentBytes)) {
        return 'file empty or too large';
      }
      return (content.caption?.length ?? 0) > limits.body ? 'caption too long' : undefined;
    }
    case 'template':
      if (!/^[a-z0-9_]{1,512}$/.test(content.name)) return 'template name';
      if (!within(content.preview, limits.body)) return 'text empty or too long';
      return content.buttons
        ? choicesProblem(content.buttons, limits.buttons, limits.buttonTitle)
        : undefined;
  }
}
