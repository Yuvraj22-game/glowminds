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
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DIALOGFLOW_PROJECT_ID: optionalNonEmptyString,
    DIALOGFLOW_LANGUAGE_CODE: z.string().trim().min(1).default("en-US"),
    GOOGLE_APPLICATION_CREDENTIALS: optionalNonEmptyString,
    GOOGLE_CREDENTIALS_JSON: optionalNonEmptyString,
    CORS_ORIGINS: z
      .string()
      .default("http://localhost:3000,http://127.0.0.1:3000")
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
    if (env.GOOGLE_APPLICATION_CREDENTIALS && env.GOOGLE_CREDENTIALS_JSON) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Set only one of GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_CREDENTIALS_JSON",
        path: ["GOOGLE_CREDENTIALS_JSON"],
      });
    }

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
