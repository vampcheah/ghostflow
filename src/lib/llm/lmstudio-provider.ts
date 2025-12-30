import { LMStudioClient } from '@lmstudio/sdk';
import type { DomSummary, LLMProvider, TestPlan, SingleStepResponse, StepHistory, ExecutionResult, LMStudioLLMConfig, TokenUsage } from '../types/index.js';
import { TestPlanSchema, SingleStepResponseSchema } from '../types/index.js';
import { getSystemPrompt, getUserPrompt, getIterativeSystemPrompt, getIterativeUserPrompt, getSummarySystemPrompt, getSummaryUserPrompt } from '../prompt/index.js';
import chalk from 'chalk';

/**
 * Extract JSON from LLM response
 * Handles <think> tags from models like Qwen3
 */
function extractJSON(content: string): string | null {
  // First remove <think>...</think> tags and their content
  let cleaned = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  
  // If there are unclosed <think> tags (response truncated), remove them as well
  if (cleaned.includes('<think>')) {
    cleaned = cleaned.replace(/<think>[\s\S]*/g, '').trim();
  }
  
  // 1. Try to match Markdown code blocks (allow ```json or just ```)
  // Use non-greedy match to extract code block content
  const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    // Even within code blocks, there might be impurities, so we continue processing the code block content as new cleaned text
    cleaned = codeBlockMatch[1].trim();
  }
  
  // 2. Try to find the first '{' and use a brace balancing algorithm to extract the full JSON object
  const firstOpen = cleaned.indexOf('{');
  
  if (firstOpen !== -1) {
    let braceCount = 0;
    let inString = false;
    let escaped = false;
    
    for (let i = firstOpen; i < cleaned.length; i++) {
        const char = cleaned[i];
        
        if (escaped) {
            escaped = false;
            continue;
        }
        
        if (char === '\\') {
            escaped = true;
            continue;
        }
        
        if (char === '"') {
            inString = !inString;
            continue;
        }
        
        if (!inString) {
            if (char === '{') {
                braceCount++;
            } else if (char === '}') {
                braceCount--;
                if (braceCount === 0) {
                    // Found JSON object end position, return full substring
                    return cleaned.substring(firstOpen, i + 1);
                }
            }
        }
    }
  }
  
  // 3. Fallback strategy: if brace balancing fails (e.g., JSON incomplete), try the old method
  const lastClose = cleaned.lastIndexOf('}');
  
  if (firstOpen !== -1 && lastClose !== -1 && lastClose > firstOpen) {
    return cleaned.substring(firstOpen, lastClose + 1);
  }
  
  return null;
}

/**
 * Internal full configuration type (with default values)
 */
interface LMStudioProviderConfig {
  modelId: string;
  baseUrl?: string;
  temperature: number;
  maxTokens: number;
  /** Whether to enable vision (requires VL model) */
  enableVision: boolean;
}

/**
 * LM Studio LLM Provider
 * Generates test plans using local LM Studio models
 */
export class LMStudioProvider implements LLMProvider {
  private config: LMStudioProviderConfig;
  private client: LMStudioClient;

  /**
   * Constructor
   * @param config LM Studio config from GhostFlowConfig.llm
   */
  constructor(config: LMStudioLLMConfig) {
    this.config = {
      modelId: config.modelId,
      baseUrl: config.baseUrl,
      temperature: config.temperature ?? 0.1,
      maxTokens: config.maxTokens ?? 4096,
      enableVision: config.enableVision ?? false
    };
    
    this.client = new LMStudioClient({
      baseUrl: this.config.baseUrl
    });
  }

  /**
   * Generate test plan (one-time mode)
   */
  async generatePlan(domSummary: DomSummary, requirement: string): Promise<TestPlan> {
    console.log(chalk.gray(`  [LMStudio] Using model: ${this.config.modelId}`));
    
    const model = await this.client.llm.model(this.config.modelId!);
    
    const systemPrompt = getSystemPrompt();
    const userPrompt = getUserPrompt(domSummary, requirement);

    console.log(chalk.gray('  [LMStudio] Sending request to LLM...'));

    const result = await model.respond([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ], {
      temperature: this.config.temperature,
      maxTokens: this.config.maxTokens
    });

    console.log(chalk.gray('  [LMStudio] Received response, parsing JSON...'));

    // Extract JSON
    const content = result.content;
    
    // Debug: output raw LLM response
    console.log(chalk.gray('  [LMStudio] Raw response:'));
    console.log(chalk.dim(content.slice(0, 500) + (content.length > 500 ? '...' : '')));
    
    const jsonStr = extractJSON(content);
    
    if (!jsonStr) {
      console.error(chalk.red('  [LMStudio] Failed to extract JSON from response'));
      console.error(chalk.dim(content));
      throw new Error('LLM response does not contain valid JSON');
    }
    
    // Debug: output extracted JSON string
    console.log(chalk.gray('  [LMStudio] Extracted JSON:'));
    console.log(chalk.dim(jsonStr.slice(0, 300) + (jsonStr.length > 300 ? '...' : '')));
    
    let parsed;
    try {
      parsed = JSON.parse(jsonStr);
    } catch (e) {
      // Show position of parse failure
      const error = e as SyntaxError;
      console.error(chalk.red('  [LMStudio] JSON Parse Error:'), error.message);
      console.error(chalk.red('  [LMStudio] Problematic JSON:'));
      console.error(chalk.dim(jsonStr));
      throw e;
    }

    // Validate using Zod
    const validated = TestPlanSchema.parse(parsed) as TestPlan;
    
    // Add token usage stats
    validated.usage = {
      promptTokens: result.stats.promptTokensCount || 0,
      completionTokens: result.stats.predictedTokensCount || 0,
      totalTokens: (result.stats.promptTokensCount || 0) + (result.stats.predictedTokensCount || 0)
    };
    
    console.log(chalk.gray(`  [LMStudio] Validated plan with ${validated.steps.length} steps`));
    console.log(chalk.gray(`  [token] ${validated.usage.promptTokens} prompt + ${validated.usage.completionTokens} completion = ${validated.usage.totalTokens} total`));
    
    return validated;
  }

  /**
   * Generate next step (iterative mode)
   * Supports vision input: if vision enabled and domSummary contains screenshot, sends multi-modal message
   */
  async generateNextStep(
    domSummary: DomSummary,
    requirement: string,
    history: StepHistory[]
  ): Promise<SingleStepResponse> {
    console.log(chalk.gray(`  [LMStudio] Iterative mode - step ${history.length + 1}`));
    
    const systemPrompt = getIterativeSystemPrompt();
    const userPromptText = getIterativeUserPrompt(domSummary, requirement, history);

    // Get model (loaded only once)
    const model = await this.client.llm.model(this.config.modelId!, { verbose: false });
    
    // Whether to use vision mode
    let useVision = this.config.enableVision && !!domSummary.screenshot;
    let imageHandle: any = null;
    
    // Prepare image (if vision enabled)
    if (useVision) {
      console.log(chalk.cyan('  [LMStudio] Vision mode enabled - preparing screenshot'));
      try {
        imageHandle = await this.client.files.prepareImageBase64(
          `screenshot-${Date.now()}.png`,
          domSummary.screenshot!
        );
        console.log(chalk.gray('  [LMStudio] Screenshot prepared successfully'));
      } catch (e) {
        console.log(chalk.yellow(`  [LMStudio] Failed to prepare screenshot: ${e}`));
        useVision = false;
      }
    }

    let parsed: any;
    let attempts = 0;
    const maxAttempts = 3;
    let lastError: Error | null = null;
    let result: any;

    while (attempts < maxAttempts) {
      attempts++;
      if (attempts > 1) {
        console.log(chalk.yellow(`  [LMStudio] Retrying (attempt ${attempts}/${maxAttempts})...`));
      }

      try {
        // Build user message
        let userMessage: { role: 'user'; content: string; images?: any[] } = {
          role: 'user',
          content: userPromptText
        };
        
        // Add image (only if vision available)
        if (useVision && imageHandle) {
          userMessage.images = [imageHandle];
        }

        // Send request
        result = await model.respond([
          { role: 'system', content: systemPrompt },
          userMessage as any
        ], {
          temperature: this.config.temperature,
          maxTokens: this.config.maxTokens
        });

        const content = result.content;
        
        // Log start of response for visibility
        console.log(chalk.gray('  [LMStudio] Response:'));
        console.log(chalk.dim(content.slice(0, 300) + (content.length > 300 ? '...' : '')));
        
        const jsonStr = extractJSON(content);
        
        if (!jsonStr) {
          // Log FULL content for debugging when it fails
          console.error(chalk.red('  [LMStudio] Failed to extract JSON from response. Full content:'));
          console.error(chalk.dim(content));
          throw new Error('LLM response does not contain valid JSON after removing <think> tags. The model may not have generated complete output.');
        }
        
        try {
          parsed = JSON.parse(jsonStr);
        } catch (e) {
          // Try to fix common unescaped quote issues
          // Pattern: "reasoning": "CONTENT", "done"
          // We look for start with "reasoning": " and end with ", "done" (or simply ", newline "done")
          // Note: This is a heuristic fix, mainly targeted at the reasoning field
          
          let fixed = false;
          const reasoningStart = jsonStr.indexOf('"reasoning"');
          // Find start quote of reasoning value
          const valueStart = jsonStr.indexOf('"', reasoningStart + '"reasoning"'.length);
          
          // Find start of next key "done" (", "done" or ","done" or newline)
          // Simply searching for ", "done" might fail due to spacing, use regex for tail anchor
          const doneMatch = jsonStr.match(/",\s*"done"/);
          
          if (reasoningStart !== -1 && valueStart !== -1 && doneMatch) {
            const valueContentStart = valueStart + 1;
            const valueContentEnd = doneMatch.index!;
            
            if (valueContentStart < valueContentEnd) {
               const content = jsonStr.substring(valueContentStart, valueContentEnd);
               // Replace all " in content with \"
               const escapedContent = content.replace(/"/g, '\\"');
               const fixedJson = jsonStr.substring(0, valueContentStart) + escapedContent + jsonStr.substring(valueContentEnd);
               
               try {
                 parsed = JSON.parse(fixedJson);
                 console.log(chalk.yellow('  [LMStudio] Automatically fixed unescaped quotes in JSON response.'));
                 fixed = true;
               } catch (fixedErr) {
                 // Fix failed, ignore
               }
            }
          }

          if (!fixed) {
            const error = e as SyntaxError;
            console.error(chalk.red('  [LMStudio] JSON Parse Error:'), error.message);
            console.error(chalk.dim('  Extracted JSON string:'), jsonStr);
            throw new Error(`JSON parsing failed: ${error.message}. The LLM response may have been truncated.`);
          }
        }
        
        // Validation logic moved inside the loop to ensure we retry on schema validation failures too
        
        // Fault tolerance: if LLM returns step but no done, default to done: false
        if (parsed.step && parsed.done === undefined) {
          parsed.done = false;
        }
        // If neither step nor done exists, default to done: true
        if (!parsed.step && parsed.done === undefined) {
          parsed.done = true;
          parsed.reason = parsed.reason || 'No more steps to execute';
        }

        const parseResult = SingleStepResponseSchema.safeParse(parsed);
        
        if (!parseResult.success) {
          console.error(chalk.red('  [LMStudio] Schema validation failed:'));
          parseResult.error.issues.forEach(issue => {
            console.error(chalk.red(`    - ${issue.path.join('.')}: ${issue.message}`));
          });
          console.error(chalk.dim('  Parsed JSON:'), JSON.stringify(parsed, null, 2));
          
          // Generate more accurate error message
          const firstIssue = parseResult.error.issues[0];
          const path = firstIssue?.path.join('.') || 'unknown';
          const code = firstIssue?.code || 'unknown';
          const message = firstIssue?.message || 'validation failed';
          throw new Error(`Schema validation failed at "${path}": ${message} (code: ${code})`);
        }
        
        // If we got here, success!
        const validated = parseResult.data as SingleStepResponse;
        
        const usage: TokenUsage = {
          promptTokens: result.stats.promptTokensCount || 0,
          completionTokens: result.stats.predictedTokensCount || 0,
          totalTokens: (result.stats.promptTokensCount || 0) + (result.stats.predictedTokensCount || 0)
        };
        
        validated.usage = usage;
        
        if (validated.done) {
          console.log(chalk.green(`  [LMStudio] Task completed: ${validated.reason || 'no reason given'}`));
        } else if (validated.step) {
          console.log(chalk.gray(`  [LMStudio] Next step: ${validated.step.description || validated.step.action}`));
        }
        
        return validated;

      } catch (e) {
        lastError = e as Error;
        // Continue to next attempt
      }
    }

    // If we're here, all attempts failed
    console.error(chalk.red(`  [LMStudio] Failed after ${maxAttempts} attempts.`));
    throw lastError;
  }

  /**
   * Summarize execution results
   * Calls LLM to generate a human-readable test report summary
   */
  async summarizeResult(result: ExecutionResult): Promise<string> {
    console.log(chalk.gray(`  [LMStudio] Summarizing test results...`));
    
    const model = await this.client.llm.model(this.config.modelId!);
    
    const systemPrompt = getSummarySystemPrompt();
    const userPrompt = getSummaryUserPrompt(result);

    const response = await model.respond([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ], {
      temperature: this.config.temperature,
      maxTokens: this.config.maxTokens
    });

    // Remove possible <think> tags
    let summary = response.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (summary.includes('<think>')) {
      summary = summary.replace(/<think>[\s\S]*/g, '').trim();
    }

    console.log(chalk.gray(`  [LMStudio] Summary generated (${summary.length} chars)`));
    
    // Print token usage details
    const usage = {
      promptTokens: response.stats.promptTokensCount || 0,
      completionTokens: response.stats.predictedTokensCount || 0,
      totalTokens: (response.stats.promptTokensCount || 0) + (response.stats.predictedTokensCount || 0)
    };
    console.log(chalk.gray(`  [token] ${usage.promptTokens} prompt + ${usage.completionTokens} completion = ${usage.totalTokens} total`));
    
    return summary;
  }

}
