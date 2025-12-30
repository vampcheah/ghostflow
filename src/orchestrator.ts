/**
 * GhostFlow Orchestrator
 * Core Hub: Executes iterative workflows, re-observing the page after each step.
 */

import chalk from 'chalk';
import { StateMachine } from './state-machine.js';
import { Observer } from './observer.js';
import { Planner } from './planner.js';
import { Runner } from './runner.js';
import { Reporter } from './reporter.js';
import { LMStudioProvider } from './lib/llm/lmstudio-provider.js';
import { ScreenshotManager } from './lib/browser/screenshot-manager.js';
import type { OrchestratorConfig, TestReport, LLMProvider, StepHistory, TestStep, StepResult, TestPlan, LMStudioLLMConfig } from './lib/types/index.js';

export { OrchestratorConfig };

const MAX_STEPS = 20; // Prevent infinite loops

export class Orchestrator {
  private config: OrchestratorConfig;
  private stateMachine: StateMachine;
  private observer: Observer;
  private planner: Planner;
  private runner: Runner;
  private reporter: Reporter;
  private llmProvider: LLMProvider;
  private screenshotManager: ScreenshotManager;

  constructor(config: OrchestratorConfig) {
    this.config = {
      timeout: 30000,
      ...config
    };

    this.stateMachine = new StateMachine();
    this.observer = new Observer();
    
    // Choose LLM Provider based on configuration
    this.llmProvider = this.createLLMProvider()!;
    this.planner = new Planner(this.llmProvider);
    
    this.screenshotManager = new ScreenshotManager({
      outputDir: './screenshots'
    });

    this.runner = new Runner({ 
      headless: config.headless,
      screenshotDir: this.screenshotManager.getOutputDir()
    });
    this.reporter = new Reporter();
  }

  /**
   * Create LLM Provider based on configuration
   */
  private createLLMProvider(): LLMProvider | undefined {
    const { llmConfig } = this.config;

    // Use default MockLLMProvider if in mock mode
    if (!llmConfig || llmConfig.provider === 'mock') {
      console.log(chalk.gray('  [Orchestrator] Using Mock LLM Provider'));
      return undefined;  // Planner will use default MockLLMProvider
    }

    // Otherwise use LM Studio (llmConfig is LMStudioLLMConfig)
    const lmstudioConfig = llmConfig as LMStudioLLMConfig;
    console.log(chalk.gray(`  [Orchestrator] Using LM Studio with model: ${lmstudioConfig.modelId}`));
    return new LMStudioProvider(lmstudioConfig);
  }

  /**
   * Start iterative workflow
   * 
   * Execution Flow:
   * 1. Initialize task
   * 2. Open target URL
   * 3. Loop: Observe → Plan next step → Execute → Record
   * 4. Reporter summarizes results
   * 5. Output final state
   */
  async start(): Promise<TestReport> {
    const history: StepHistory[] = [];
    const allSteps: TestStep[] = [];
    const allResults: StepResult[] = [];
    const startTime = new Date();

    try {
      // Step 1: Initialize
      console.log(chalk.blue('1. Initializing task...'));
      this.stateMachine.start();

      // Step 2: Open target URL
      console.log(chalk.blue('2. Opening target URL...'));
      const page = await this.runner.open(this.config.url);

      // Step 3: Wait for page stability
      console.log(chalk.blue('3. Waiting for page stability...'));
      await this.waitForStability(page);

      // Step 4: Iterative execution
      console.log(chalk.blue('4. Starting iterative execution...'));
      
      for (let stepNum = 1; stepNum <= MAX_STEPS; stepNum++) {
        console.log(chalk.cyan(`\n--- Iteration ${stepNum} ---`));
        
        // 4a. Capture current page (for vision LLM)
        console.log(chalk.gray('  [Screenshot] Capturing page...'));
        const screenshot = await this.screenshotManager.captureForVLM(page, `step-${stepNum}`);
        
        // 4b. Re-observe page
        console.log(chalk.gray('  [Observe] Extracting page state...'));
        const domSummary = await this.observer.extractDomSummary(page);
        
        // Add screenshot to DomSummary
        domSummary.screenshot = screenshot.base64;
        domSummary.hasModal = this.detectModal(domSummary);
        
        console.log(chalk.gray(`  [Observe] Found ${domSummary.elements.length} elements, hasModal: ${domSummary.hasModal}`));

        // 4b. Request LLM to decide next step
        console.log(chalk.gray('  [Plan] Asking LLM for next step...'));
        
        if (!this.llmProvider.generateNextStep) {
          throw new Error('LLM Provider does not support iterative mode');
        }
        
        const response = await this.llmProvider.generateNextStep(
          domSummary,
          this.config.prompt,
          history
        );

        // 4c. Check if complete
        if (response.done) {
          if (response.reasoning) {
            console.log(chalk.gray(`  [Thought] ${response.reasoning}`));
          }
          console.log(chalk.green(`\n✓ Task completed: ${response.reason || 'Goal achieved'}`));
          break;
        }

        if (!response.step) {
          console.log(chalk.yellow('  [Plan] No step returned, ending loop'));
          break;
        }

        // 4d. Execute step
        const step = response.step;
        
        // Resolve Element ID to Selector
        if (step.elementId !== undefined && step.elementId !== null) {
          const selector = domSummary.idMap[step.elementId];
          if (selector) {
            step.selector = selector;
          } else {
             console.warn(chalk.yellow(`  [Execute] ⚠️ Element ID ${step.elementId} not found in map`));
          }
        }

        if (response.reasoning) {
           console.log(chalk.gray(`  [Thought] ${response.reasoning}`));
        }

        allSteps.push(step);
        
        console.log(chalk.gray(`  [Execute] ${step.description || step.action}`));
        const result = await this.runner.executeStep(step, stepNum - 1);
        allResults.push(result);

        // 4e. Record history
        history.push({
          step,
          result: result.status,
          error: result.error
        });

        if (result.status === 'success') {
          console.log(chalk.green(`  [Result] ✓ Success (${result.duration}ms)`));
        } else {
          console.log(chalk.red(`  [Result] ✗ ${result.error}`));
          // Don't stop on failure, let LLM decide next step
        }

        // Print token usage details
        if (response.usage) {
          console.log(chalk.gray(`  [token] ${response.usage.promptTokens} prompt + ${response.usage.completionTokens} completion = ${response.usage.totalTokens} total`));
        }
        
        // Show screenshot path (for both success and failure)
        if (result.screenshot) {
          console.log(chalk.gray(`  [Screenshot] ${result.screenshot}`));
        }

        // 4f. Briefly wait for page stability
        await this.waitForStability(page);
      }

      const endTime = new Date();

      // Step 5: Generate report
      console.log(chalk.blue('\n5. Generating report...'));
      
      // Build compatible TestPlan and ExecutionResult
      const testPlan: TestPlan = {
        name: 'Iterative Test',
        description: this.config.prompt,
        steps: allSteps
      };

      const executionResult = {
        plan: testPlan,
        results: allResults,
        totalDuration: endTime.getTime() - startTime.getTime(),
        startTime,
        endTime
      };

      const report = this.reporter.generateReport(
        this.config.url,
        this.config.prompt,
        executionResult
      );

      // Step 6: Complete
      console.log(chalk.blue('6. Workflow completed.'));
      this.stateMachine.complete();

      // Print report
      this.reporter.printReport(report);

      return report;

    } catch (error) {
      // Error handling
      this.stateMachine.fail(error instanceof Error ? error : new Error(String(error)));
      console.error(chalk.red('Workflow failed:'), error);
      throw error;

    } finally {
      // Clean up resources
      await this.runner.close();
    }
  }

  /**
   * Wait for page to stabilize (optional extra wait)
   */
  private async waitForStability(page: import('playwright').Page): Promise<void> {
    // Wait an extra 500ms to ensure dynamic content is loaded
    await page.waitForTimeout(500);
    
    // Wait for no network requests
    try {
      await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
      // Timeout is not considered a failure, continue execution
      console.log(chalk.gray('   Network idle timeout, continuing...'));
    }
  }

  /**
   * Detect if Modal/Dialog exists on the page
   * Check by examining the container property of elements
   */
  private detectModal(domSummary: import('./lib/types/index.js').DomSummary): boolean {
    return domSummary.elements.some(el => 
      el.container === 'Modal' || el.container === 'Overlay'
    );
  }

  /**
   * Get current status
   */
  getStatus() {
    return this.stateMachine.getStatus();
  }

  /**
   * Get error information
   */
  getError() {
    return this.stateMachine.getError();
  }
}
