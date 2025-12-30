/**
 * GhostFlow Runner
 * 浏览器执行层：执行真实页面操作，模拟真实用户行为
 */

import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { TestStep, StepResult, ExecutionResult, TestPlan } from './lib/types/index.js';
import chalk from 'chalk';
import * as fs from 'fs';
import * as path from 'path';

export interface RunnerConfig {
  headless: boolean;
  screenshotDir?: string;
  defaultTimeout?: number;
}

export class Runner {
  private config: RunnerConfig;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  constructor(config: RunnerConfig) {
    this.config = {
      headless: config.headless,
      screenshotDir: config.screenshotDir || './screenshots',
      defaultTimeout: config.defaultTimeout || 5000
    };
  }

  /**
   * 启动浏览器并打开页面
   */
  async open(url: string): Promise<Page> {
    console.log(chalk.gray('  [Runner] Launching browser...'));
    
    this.browser = await chromium.launch({
      headless: this.config.headless
    });

    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 720 }
    });

    this.page = await this.context.newPage();
    
    console.log(chalk.gray(`  [Runner] Navigating to ${url}...`));
    await this.page.goto(url, { waitUntil: 'networkidle' });
    
    console.log(chalk.gray('  [Runner] Page loaded successfully'));
    
    return this.page;
  }

  /**
   * 获取当前页面
   */
  getPage(): Page {
    if (!this.page) {
      throw new Error('Browser not opened. Call open() first.');
    }
    return this.page;
  }

  /**
   * 执行测试计划
   */
  async executePlan(plan: TestPlan): Promise<ExecutionResult> {
    if (!this.page) {
      throw new Error('Browser not opened. Call open() first.');
    }

    const startTime = new Date();
    const results: StepResult[] = [];

    console.log(chalk.gray(`  [Runner] Executing ${plan.steps.length} steps...`));

    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i];
      console.log(chalk.gray(`    Step ${i + 1}/${plan.steps.length}: ${step.description || step.action}`));
      
      const result = await this.executeStep(step, i);
      results.push(result);

      // 如果步骤失败，立即停止执行后续步骤
      if (result.status === 'failed') {
        console.log(chalk.yellow(`    ⚠ Step failed: ${result.error}`));
        break;
      }
    }

    const endTime = new Date();

    return {
      plan,
      results,
      totalDuration: endTime.getTime() - startTime.getTime(),
      startTime,
      endTime
    };
  }

  /**
   * 执行单个步骤（公开方法，用于迭代模式）
   */
  async executeStep(step: TestStep, index: number = 0): Promise<StepResult> {
    const startTime = Date.now();
    const timeout = step.timeout || this.config.defaultTimeout!;

    try {
      switch (step.action) {
        case 'click':
          await this.executeClick(step, timeout);
          break;
        case 'input':
          await this.executeInput(step, timeout);
          break;
        case 'wait':
          await this.executeWait(step);
          break;
        case 'assert':
          await this.executeAssert(step, timeout);
          break;
        case 'scroll':
          await this.executeScroll(step);
          break;
        case 'hover':
          await this.executeHover(step, timeout);
          break;
        case 'navigate':
          await this.executeNavigate(step);
          break;
        default:
          throw new Error(`Unknown action: ${step.action}`);
      }

      return {
        step,
        status: 'success',
        duration: Date.now() - startTime
      };
    } catch (error) {
      // 截图记录错误
      const screenshot = await this.takeScreenshot(`error-step-${index}`);
      
      // 格式化错误信息为简洁的中文描述
      const formattedError = this.formatErrorMessage(error, step);
      
      return {
        step,
        status: 'failed',
        error: formattedError,
        screenshot,
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * 格式化错误信息，将 Playwright 的详细错误转为简洁的中文描述
   */
  private formatErrorMessage(error: unknown, step: TestStep): string {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const actionDesc = step.description || step.action;
    
    // 超时类型错误
    if (rawMessage.includes('Timeout')) {
      return `操作超时：执行"${actionDesc}"时未能响应`;
    }
    
    // 元素未找到
    if (rawMessage.includes('not found') || rawMessage.includes('No element matches selector')) {
      return `元素未找到：无法定位目标元素`;
    }
    
    // 元素不可点击/不可用
    if (rawMessage.includes('not enabled') || rawMessage.includes('not visible')) {
      return `元素不可用：目标元素当前无法操作`;
    }
    
    // 元素被拦截
    if (rawMessage.includes('intercept') || rawMessage.includes('other element')) {
      return `元素被遮挡：目标元素被其他元素覆盖`;
    }
    
    // 其他情况返回简化信息（只取第一行）
    const firstLine = rawMessage.split('\n')[0];
    return firstLine.length > 80 ? firstLine.substring(0, 80) + '...' : firstLine;
  }

  /**
   * 模拟真实用户点击
   */
  private async executeClick(step: TestStep, timeout: number): Promise<void> {
    if (!step.selector) throw new Error('Click action requires selector');
    
    // 添加随机延迟模拟真实用户
    await this.humanDelay();
    
    const element = await this.page!.waitForSelector(step.selector, { timeout });
    
    // 确保元素可见且可点击
    await element?.scrollIntoViewIfNeeded();
    await element?.click();
  }

  /**
   * 模拟真实用户输入（逐字输入）
   */
  private async executeInput(step: TestStep, timeout: number): Promise<void> {
    if (!step.selector) throw new Error('Input action requires selector');
    if (step.value === undefined || step.value === null) throw new Error('Input action requires value');
    
    await this.humanDelay();
    
    const element = await this.page!.waitForSelector(step.selector, { timeout });
    await element?.scrollIntoViewIfNeeded();
    
    // 清空现有内容
    await element?.fill('');
    
    // 逐字输入，模拟真实用户
    for (const char of step.value) {
      await element?.type(char, { delay: this.randomDelay(50, 150) });
    }
  }

  /**
   * 等待指定时间
   */
  private async executeWait(step: TestStep): Promise<void> {
    const waitTime = step.timeout || 1000;
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }

  /**
   * 断言元素存在
   */
  private async executeAssert(step: TestStep, timeout: number): Promise<void> {
    if (!step.selector) throw new Error('Assert action requires selector');
    
    const element = await this.page!.waitForSelector(step.selector, { timeout });
    if (!element) {
      throw new Error(`Element not found: ${step.selector}`);
    }
  }

  /**
   * 滚动页面
   */
  private async executeScroll(step: TestStep): Promise<void> {
    if (step.selector) {
      const element = await this.page!.$(step.selector);
      await element?.scrollIntoViewIfNeeded();
    } else {
      // 滚动到页面底部
      await this.page!.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    }
  }

  /**
   * 悬停在元素上
   */
  private async executeHover(step: TestStep, timeout: number): Promise<void> {
    if (!step.selector) throw new Error('Hover action requires selector');
    
    await this.humanDelay();
    const element = await this.page!.waitForSelector(step.selector, { timeout });
    await element?.hover();
  }

  /**
   * 导航到 URL
   */
  private async executeNavigate(step: TestStep): Promise<void> {
    if (!step.value) throw new Error('Navigate action requires value (URL)');
    
    await this.page!.goto(step.value, { waitUntil: 'networkidle' });
  }

  /**
   * 模拟真实用户的随机延迟
   */
  private async humanDelay(): Promise<void> {
    const delay = this.randomDelay(200, 500);
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * 生成随机延迟
   */
  private randomDelay(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  /**
   * 截图
   */
  async takeScreenshot(name: string): Promise<string> {
    if (!this.page) return '';
    
    // 确保截图目录存在
    if (!fs.existsSync(this.config.screenshotDir!)) {
      fs.mkdirSync(this.config.screenshotDir!, { recursive: true });
    }

    const filename = `${name}-${Date.now()}.png`;
    const filepath = path.join(this.config.screenshotDir!, filename);
    
    await this.page.screenshot({ path: filepath, fullPage: true });
    
    return filepath;
  }

  /**
   * 关闭浏览器
   */
  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
      this.page = null;
    }
  }
}
