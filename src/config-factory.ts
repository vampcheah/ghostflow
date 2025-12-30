import { defaultConfig } from './lib/config/index.js';
import type { GhostFlowConfig, OrchestratorConfig, LMStudioLLMConfig } from './lib/types/index.js';

/**
 * 合并配置
 */
export function mergeConfig(partial: Partial<GhostFlowConfig>): GhostFlowConfig {
  return {
    llm: { 
      ...defaultConfig.llm, 
      ...partial.llm,
      // 深度合并 lmstudio 配置
      lmstudio: partial.llm?.lmstudio 
        ? { ...defaultConfig.llm.lmstudio, ...partial.llm.lmstudio }
        : defaultConfig.llm.lmstudio
    },
    browser: { ...defaultConfig.browser, ...partial.browser },
    behavior: { ...defaultConfig.behavior, ...partial.behavior }
  };
}

/**
 * 获取当前激活的 LLM 配置
 * 优先使用 lmstudio，如果没有则使用 mock
 */
function getActiveLLMConfig(llm: GhostFlowConfig['llm']): LMStudioLLMConfig | { provider: 'mock' } {
  if (llm.lmstudio) {
    return llm.lmstudio;
  }
  if (llm.mock) {
    return llm.mock;
  }
  // 默认返回 mock
  return { provider: 'mock' };
}

/**
 * 根据 CLI 参数创建配置
 */
export function createConfigFromCLI(options: {
  url: string;
  prompt: string;
  model?: string;
  headless?: boolean;
}): { orchestratorConfig: OrchestratorConfig; ghostflowConfig: GhostFlowConfig } {
  // 获取默认 modelId
  const defaultModelId = defaultConfig.llm.lmstudio?.modelId || 'mock';
  
  const model = options.model || defaultModelId;
  const isMock = model === 'mock';

  // 根据 model 创建配置
  const ghostflowConfig = mergeConfig({
    llm: isMock 
      ? { mock: { provider: 'mock' as const } }
      : { 
          lmstudio: {
            ...defaultConfig.llm.lmstudio!,
            modelId: model
          }
        },
    browser: {
      ...defaultConfig.browser,
      headless: options.headless ?? defaultConfig.browser.headless
    }
  });

  // 获取激活的 LLM 配置
  const activeLLMConfig = getActiveLLMConfig(ghostflowConfig.llm);
  
  // 获取 model 名称用于显示
  const modelName = activeLLMConfig.provider === 'lmstudio'
    ? (activeLLMConfig as LMStudioLLMConfig).modelId
    : 'mock';

  const orchestratorConfig: OrchestratorConfig = {
    url: options.url,
    prompt: options.prompt,
    model: modelName,
    llmConfig: activeLLMConfig,
    headless: ghostflowConfig.browser.headless,
    timeout: ghostflowConfig.browser.timeout
  };

  return { orchestratorConfig, ghostflowConfig };
}
