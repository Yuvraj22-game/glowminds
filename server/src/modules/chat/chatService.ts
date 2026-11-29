import type { NluProvider } from "../nlu/nluProvider";

export class ChatService {
  constructor(
    private readonly nluProvider: NluProvider,
    private readonly languageCode: string,
  ) {}

  sendMessage(message: string, sessionId: string) {
    return this.nluProvider.detectIntent(message, sessionId, this.languageCode);
  }
}
