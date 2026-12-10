// OpenAI-compatible providers. Adding one = adding an entry here.
// Pure data (no imports) so both configStore and the provider factory can use it.
//
// Model IDs are suggestions for the Settings dropdown. They are NOT validated against a whitelist
// (providers rename models often) — check your provider's console if a call returns 404/400.
// Override any base URL with <PREFIX>_BASE_URL in .env (e.g. QWEN_BASE_URL).

export const COMPAT_PROVIDERS = {
  qwen: {
    label:   "Qwen (Alibaba Model Studio)",
    baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", // Singapore/international; key must be from the same region
    envKey:  "QWEN_API_KEY",
    models:  ["qwen-flash", "qwen-plus"],
    region:  "cn",
    cost:    "free quota",
    note:    "New accounts: 1M free tokens per model for 90 days (Singapore region only).",
  },
  zhipu: {
    label:   "Zhipu GLM (z.ai)",
    baseURL: "https://api.z.ai/api/paas/v4",
    envKey:  "ZAI_API_KEY",
    models:  ["glm-4.7-flash", "glm-4.5-flash"],
    region:  "cn",
    cost:    "free models",
    note:    "Flash models are listed as free. Limits are set by Zhipu.",
  },
  siliconflow: {
    label:   "SiliconFlow",
    baseURL: "https://api.siliconflow.com/v1",
    envKey:  "SILICONFLOW_API_KEY",
    models:  ["Qwen/Qwen3-8B", "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B"],
    region:  "cn",
    cost:    "free models",
    note:    "A few small models are free, plus a small starter credit.",
  },
  deepseek: {
    label:   "DeepSeek",
    baseURL: "https://api.deepseek.com",
    envKey:  "DEEPSEEK_API_KEY",
    models:  ["deepseek-chat"],
    region:  "cn",
    cost:    "paid (very cheap)",
    note:    "No confirmed free quota. Roughly $0.14 in / $0.28 out per 1M tokens.",
  },
  openrouter: {
    label:   "OpenRouter (free models)",
    baseURL: "https://openrouter.ai/api/v1",
    envKey:  "OPENROUTER_API_KEY",
    models:  ["meta-llama/llama-3.3-70b-instruct:free"],
    region:  "global",
    cost:    "free models",
    note:    "Free models are limited to about 50 requests per day.",
  },
};

/** Providers whose servers are in China: blocked for therapy sessions. */
export const isRestrictedForTherapy = (provider) => COMPAT_PROVIDERS[provider]?.region === "cn";
