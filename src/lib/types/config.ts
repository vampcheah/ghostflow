/**
 * GhostFlow CLI Configuration Types
 */

// ============================================
// LLM Provider Configuration Types
// ============================================

/**
 * LM Studio Provider Configuration
 */
export interface LMStudioLLMConfig {
  provider: 'lmstudio';
  modelId: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  /** Whether to enable vision (requires VL model like Qwen-VL) */
  enableVision?: boolean;
}

/**
 * Mock Provider Configuration (for testing)
 */
export interface MockLLMConfig {
  provider: 'mock';
}

// ============================================
// Main Configuration Type
// ============================================

export interface GhostFlowConfig {
  // LLM Configuration - each provider is a separate key
  llm: {
    lmstudio?: LMStudioLLMConfig;
    mock?: MockLLMConfig;
  };

  // Browser Configuration
  browser: {
    headless: boolean;
    viewport: { width: number; height: number };
    timeout: number;
    screenshotDir: string;
  };

  // User Behavior Simulation Configuration
  behavior: {
    clickDelay: { min: number; max: number };
    typeDelay: { min: number; max: number };
    retryCount: number;
  };
}

export interface OrchestratorConfig {
  url: string;
  prompt: string;
  model: string;
  llmConfig: LMStudioLLMConfig | MockLLMConfig;
  headless: boolean;
  timeout?: number;
}
