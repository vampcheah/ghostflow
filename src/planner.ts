/**
 * GhostFlow Planner
 * 将人类需求转换为结构化的用户操作步骤
 * 支持 LLM 可替换，当前使用 Mock 实现
 */

import type { DomSummary, LLMProvider, TestPlan } from './lib/types/index.js';
import { TestPlanSchema } from './lib/types/index.js';
import chalk from 'chalk';

/**
 * Mock LLM Provider
 * 用于开发和测试，返回简单的默认测试计划
 */
export class MockLLMProvider implements LLMProvider {
  async generatePlan(domSummary: DomSummary, requirement: string): Promise<TestPlan> {
    console.log(chalk.gray('  [Planner] Using Mock LLM Provider'));
    
    // 分析页面元素，生成基本的测试步骤
    const steps: TestPlan['steps'] = [];

    // 添加等待步骤
    steps.push({
      action: 'wait',
      timeout: 2000,
      description: '等待页面加载完成'
    });

    // 如果有输入框，添加输入测试
    const inputElements = domSummary.elements.filter(
      el => el.tag === 'input' && el.type !== 'hidden' && el.type !== 'submit'
    );
    
    for (const input of inputElements.slice(0, 3)) {
      steps.push({
        action: 'input',
        selector: input.selector,
        value: 'test input',
        description: `在 ${input.placeholder || input.selector} 中输入内容`
      });
    }

    // 如果有按钮，添加点击测试
    const buttons = domSummary.elements.filter(
      el => el.tag === 'button' || 
           (el.tag === 'input' && el.type === 'submit') ||
           el.role === 'button'
    );
    
    for (const button of buttons.slice(0, 2)) {
      steps.push({
        action: 'click',
        selector: button.selector,
        description: `点击 ${button.text || button.ariaLabel || '按钮'}`
      });
    }

    // 如果有链接，添加导航测试
    const links = domSummary.elements.filter(el => el.tag === 'a');
    if (links.length > 0) {
      const firstLink = links[0];
      steps.push({
        action: 'click',
        selector: firstLink.selector,
        description: `点击链接: ${firstLink.text || firstLink.selector}`
      });
    }

    // 确保至少有一个步骤
    if (steps.length === 1) {
      steps.push({
        action: 'assert',
        selector: 'body',
        description: '验证页面加载成功'
      });
    }

    return {
      name: `Auto-generated plan for: ${requirement}`,
      description: `Based on page: ${domSummary.title}`,
      steps
    };
  }

  async summarizeResult(): Promise<string> {
    return 'Mock summary: Test execution completed.';
  }
}

/**
 * Planner 主类
 * 协调 LLM Provider 完成测试计划生成
 */
export class Planner {
  private provider: LLMProvider;

  constructor(provider?: LLMProvider) {
    this.provider = provider || new MockLLMProvider();
  }

  /**
   * 生成测试计划
   * @param domSummary 页面 DOM 摘要
   * @param requirement 测试需求描述
   */
  async generatePlan(domSummary: DomSummary, requirement: string): Promise<TestPlan> {
    console.log(chalk.gray('  [Planner] Generating test plan...'));
    
    const plan = await this.provider.generatePlan(domSummary, requirement);

    // 使用 Zod 校验输出
    const validated = TestPlanSchema.parse(plan);
    
    console.log(chalk.gray(`  [Planner] Generated ${validated.steps.length} steps`));
    
    return validated;
  }

  /**
   * 设置 LLM Provider
   */
  setProvider(provider: LLMProvider): void {
    this.provider = provider;
  }
}
