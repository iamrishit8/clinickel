export interface TextMessage {
  /** `+91` and ten digits. */
  to: string;
  text: string;
}

export interface Sms {
  /** Rejects when the message could not be handed over, such as with no internet. */
  send(message: TextMessage): Promise<void>;
}
