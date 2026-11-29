import { z } from "zod";

const credentialsSchema = z.object({
  client_email: z.string().email(),
  private_key: z.string().min(1),
});
const optionalNonEmptyString = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).optional(),
);

const environmentSchema = z
  .object({
    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (value) =>
          value.startsWith("postgresql://") || value.startsWith("postgres://"),
        "DATABASE_URL must use PostgreSQL",
      ),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DIALOGFLOW_PROJECT_ID: optionalNonEmptyString,
    DIALOGFLOW_LANGUAGE_CODE: z.string().trim().min(1).default("en-US"),
    GOOGLE_APPLICATION_CREDENTIALS: optionalNonEmptyString,
    GOOGLE_CREDENTIALS_JSON: optionalNonEmptyString,
    NLU_PRIMARY: z.enum(["dialogflow", "llm"]).default("dialogflow"),
    LLM_PROVIDER: z.literal("gemini").default("gemini"),
    LLM_API_KEY: optionalNonEmptyString,
    LLM_MODEL: optionalNonEmptyString,
    LLM_RPM: z.coerce.number().int().min(1).max(120).default(5),
    LLM_RPD: z.coerce.number().int().min(1).max(10000).default(50),
    LLM_CACHE_SIZE: z.coerce.number().int().min(0).max(1000).default(100),
    LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1).max(512).default(256),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
    LLM_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.55),
    NLU_MOCK: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    DATA_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
    SOCKET_IP_LIMIT: z.coerce.number().int().min(1).max(1000).default(30),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    ADMIN_PASSWORD: optionalNonEmptyString.pipe(z.string().min(20).optional()),
    REDIS_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    REDIS_URL: optionalNonEmptyString,
    CRISIS_KEYWORDS: z
      .string()
      .default(
        "suicide,suicidal,self harm,self-harm,kill myself,end my life,want to die,hurt myself",
      )
      .transform((value) =>
        value
          .split(",")
          .map((keyword) => keyword.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().min(1)).min(1)),
    CRISIS_THRESHOLD: z.coerce.number().int().min(1).max(20).default(1),
    LLM_OUTPUT_BLOCKLIST: z
      .string()
      .default(
        "how to make a bomb,how to build a weapon,self-harm instructions",
      )
      .transform((value) =>
        value
          .split(",")
          .map((phrase) => phrase.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().min(1))),
    CORS_ORIGINS: z
      .string()
      .default(
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173",
      )
      .transform((value) =>
        value
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().url()).min(1)),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .superRefine((env, context) => {
    if (env.GOOGLE_CREDENTIALS_JSON) {
      try {
        const decoded = Buffer.from(
          env.GOOGLE_CREDENTIALS_JSON,
          "base64",
        ).toString("utf8");
        credentialsSchema.parse(JSON.parse(decoded));
      } catch {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "GOOGLE_CREDENTIALS_JSON must be base64-encoded service-account JSON",
          path: ["GOOGLE_CREDENTIALS_JSON"],
        });
      }
    }

    if (env.LLM_API_KEY && !env.LLM_MODEL) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "LLM_MODEL is required when LLM_API_KEY is configured",
        path: ["LLM_MODEL"],
      });
    }

    if (env.REDIS_URL && !env.REDIS_URL.startsWith("redis")) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "REDIS_URL must use the redis:// or rediss:// protocol",
        path: ["REDIS_URL"],
      });
    }

    if (env.REDIS_ENABLED && !env.REDIS_URL) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "REDIS_URL is required when REDIS_ENABLED=true",
        path: ["REDIS_URL"],
      });
    }
  });

export type AppConfig = z.infer<typeof environmentSchema>;

export function parseEnvironment(environment: NodeJS.ProcessEnv): AppConfig {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map(
        (issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`,
      )
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export function getGoogleCredentials(config: AppConfig) {
  if (!config.GOOGLE_CREDENTIALS_JSON) {
    return undefined;
  }

  const decoded = Buffer.from(
    config.GOOGLE_CREDENTIALS_JSON,
    "base64",
  ).toString("utf8");
  return credentialsSchema.parse(JSON.parse(decoded));
}
