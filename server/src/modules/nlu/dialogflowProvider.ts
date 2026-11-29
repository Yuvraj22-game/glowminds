import { SessionsClient } from "@google-cloud/dialogflow";
import { getGoogleCredentials } from "../../config/env";
import type { AppConfig } from "../../config/env";
import type { NluProvider, NluResult } from "./nluProvider";

interface DialogflowQueryResult {
  fulfillmentText?: string | null;
  intent?: { displayName?: string | null; isFallback?: boolean | null } | null;
  intentDetectionConfidence?: number | null;
}

interface DialogflowRequest {
  session: string;
  queryInput: { text: { text: string; languageCode: string } };
}

export interface DialogflowClient {
  projectAgentSessionPath(projectId: string, sessionId: string): string;
  detectIntent(
    request: DialogflowRequest,
  ): Promise<[{ queryResult?: DialogflowQueryResult | null }]>;
}

const FALLBACK_REPLY =
  "I didn't understand that. Can you try asking differently?";

export class DialogflowProvider implements NluProvider {
  private readonly client: DialogflowClient;
  private readonly projectId: string | undefined;

  constructor(
    private readonly config: AppConfig,
    client?: DialogflowClient,
    private readonly timeoutMs = 5_000,
    private readonly retryDelayMs = 100,
  ) {
    this.projectId = config.DIALOGFLOW_PROJECT_ID;
    if (client) {
      this.client = client;
    } else {
      const credentials = getGoogleCredentials(config);
      const sdkClient = new SessionsClient({
        ...(!credentials && config.GOOGLE_APPLICATION_CREDENTIALS
          ? { keyFilename: config.GOOGLE_APPLICATION_CREDENTIALS }
          : {}),
        ...(credentials ? { credentials } : {}),
      });
      this.client = {
        projectAgentSessionPath: (projectId, sessionId) =>
          sdkClient.projectAgentSessionPath(projectId, sessionId),
        detectIntent: async (request) => {
          const [response] = await sdkClient.detectIntent(request);
          const result = response.queryResult;
          return [
            {
              queryResult: result
                ? {
                    fulfillmentText: result.fulfillmentText ?? undefined,
                    intent: result.intent
                      ? {
                          displayName: result.intent.displayName ?? undefined,
                          isFallback: result.intent.isFallback ?? undefined,
                        }
                      : undefined,
                    intentDetectionConfidence:
                      result.intentDetectionConfidence ?? undefined,
                  }
                : undefined,
            },
          ];
        },
      };
    }
  }

  async detectIntent(
    text: string,
    sessionId: string,
    languageCode: string,
  ): Promise<NluResult> {
    if (!this.projectId) {
      throw new Error("DIALOGFLOW_PROJECT_ID is not configured");
    }

    const request: DialogflowRequest = {
      session: this.client.projectAgentSessionPath(this.projectId, sessionId),
      queryInput: { text: { text, languageCode } },
    };

    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [response] = await this.withTimeout(
          this.client.detectIntent(request),
        );
        const result = response.queryResult;
        if (!result) {
          throw new Error("Dialogflow returned no query result");
        }

        return {
          reply: result.fulfillmentText || FALLBACK_REPLY,
          intent: result.intent?.displayName ?? null,
          confidence: result.intentDetectionConfidence ?? 0,
          isFallback: result.intent?.isFallback ?? false,
          source: "dialogflow",
        };
      } catch (error) {
        lastError = error;
        if (attempt === 0) {
          await new Promise((resolve) =>
            setTimeout(resolve, this.retryDelayMs),
          );
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Dialogflow request failed");
  }

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Dialogflow request timed out")),
        this.timeoutMs,
      );
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }
}
