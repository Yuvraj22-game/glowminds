export interface NluResult {
  reply: string;
  intent: string | null;
  confidence: number;
  isFallback: boolean;
}

export interface NluProvider {
  detectIntent(
    text: string,
    sessionId: string,
    languageCode: string,
  ): Promise<NluResult>;
}
