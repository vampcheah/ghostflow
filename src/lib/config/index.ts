import type { GhostFlowConfig } from '../types/index.js';

/**
 * Default Configuration
 */
export const defaultConfig: GhostFlowConfig = {
  llm: {
    lmstudio:{
      provider: 'lmstudio',
      modelId: 'qwen3-vl-2b-instruct',
      baseUrl: 'ws://localhost:1234',
      temperature: 0.1,
      maxTokens: 8196,
      enableVision: true
    }
  },
  browser: {
    headless: true,
    viewport: { width: 1280, height: 720 },
    timeout: 30000,
    screenshotDir: './screenshots'
  },
  behavior: {
    clickDelay: { min: 200, max: 500 },
    typeDelay: { min: 50, max: 150 },
    retryCount: 2
  }
};
