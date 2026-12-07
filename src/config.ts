import { randomBytes } from "node:crypto";
import { z } from "zod";

const optionalNonEmpty = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    schema.optional()
  );

const ConfigSchema = z.object({
  PORT: optionalNonEmpty(z.coerce.number().int().min(1).max(65535)).default(8090),
  PUBLIC_URL: optionalNonEmpty(z.string().url()).transform((u) =>
    u ? u.replace(/\/+$/, "") : undefined
  ),
  DATA_DIR: optionalNonEmpty(z.string().min(1)).default("./data"),
  SIGNAL_CLI_URL: optionalNonEmpty(z.string().url())
    .default("http://signal-cli:8080")
    .transform((u) => u.replace(/\/+$/, "")),
  ADMIN_PASSWORD: z.string().default(""),
  SESSION_SECRET: z.string().default(""),
  LOCAL_MCP_API_KEY: z.string().default(""),
  DEVICE_NAME: optionalNonEmpty(z.string().min(1)).default("Signal Agent Hub"),
  ALLOW_UNSAFE_LOCAL_WEBHOOKS: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  MCP_READONLY: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  ENABLE_DANGEROUS_ACCOUNT_TOOLS: z
    .enum(["true", "false", "1", "0", ""])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  MCP_TOOL_PROFILE: optionalNonEmpty(z.enum(["core", "full"])).default("full"),
});

export interface AppConfig {
  port: number;
  publicUrl: string;
  dataDir: string;
  signalCliUrl: string;
  adminPassword: string;
  sessionSecret: string;
  localMcpApiKey: string;
  deviceName: string;
  allowUnsafeLocalWebhooks: boolean;
  mcpReadonly?: boolean;
  enableDangerousAccountTools?: boolean;
  mcpToolProfile?: "core" | "full";
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = ConfigSchema.parse(env);
  return {
    port: parsed.PORT,
    publicUrl: parsed.PUBLIC_URL || `http://localhost:${parsed.PORT}`,
    dataDir: parsed.DATA_DIR,
    signalCliUrl: parsed.SIGNAL_CLI_URL,
    adminPassword: parsed.ADMIN_PASSWORD,
    sessionSecret: parsed.SESSION_SECRET || randomBytes(32).toString("hex"),
    localMcpApiKey: parsed.LOCAL_MCP_API_KEY,
    deviceName: parsed.DEVICE_NAME,
    allowUnsafeLocalWebhooks: parsed.ALLOW_UNSAFE_LOCAL_WEBHOOKS,
    mcpReadonly: parsed.MCP_READONLY,
    enableDangerousAccountTools: parsed.ENABLE_DANGEROUS_ACCOUNT_TOOLS,
    mcpToolProfile: parsed.MCP_TOOL_PROFILE,
  };
}
