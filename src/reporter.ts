/**
 * GhostFlow Reporter
 * 结果分析层：汇总执行结果，生成可读的测试报告
 */

import type { ExecutionResult, Issue, TestReport, StepResult } from './lib/types/index.js';
import chalk from 'chalk';

export class Reporter {
  /**
   * 生成测试报告
   */
  generateReport(
    url: string,
    requirement: string,
    executionResult: ExecutionResult
  ): TestReport {
    const issues = this.analyzeIssues(executionResult.results);
    
    const hasBlocker = issues.some(i => i.severity === 'blocker');
    const status = hasBlocker ? 'failed' : 'passed';
    
    const summary = this.generateSummary(executionResult, issues);

    return {
      url,
      requirement,
      status,
      summary,
      executionResult,
      issues,
      generatedAt: new Date()
    };
  }

  /**
   * 分析执行结果，识别问题
   */
  private analyzeIssues(results: StepResult[]): Issue[] {
    const issues: Issue[] = [];

    for (const result of results) {
      if (result.status === 'failed') {
        // 判断问题严重程度
        const severity = this.determineSeverity(result);
        
        issues.push({
          severity,
          step: result.step,
          message: result.error || 'Unknown error',
          screenshot: result.screenshot
        });
      }
    }

    return issues;
  }

  /**
   * 确定问题严重程度
   */
  private determineSeverity(result: StepResult): Issue['severity'] {
    const { step, error } = result;
    
    // 关键操作失败 = 阻断
    if (step.action === 'click' || step.action === 'input') {
      if (error?.includes('not found') || error?.includes('timeout')) {
        return 'blocker';
      }
    }

    // 断言失败 = 阻断
    if (step.action === 'assert') {
      return 'blocker';
    }

    // 导航失败 = 阻断
    if (step.action === 'navigate') {
      return 'blocker';
    }

    // 其他情况 = UX 问题
    return 'ux';
  }

  /**
   * 生成报告摘要
   */
  private generateSummary(result: ExecutionResult, issues: Issue[]): string {
    const total = result.results.length;
    const passed = result.results.filter(r => r.status === 'success').length;
    const failed = result.results.filter(r => r.status === 'failed').length;
    
    const blockers = issues.filter(i => i.severity === 'blocker').length;
    const uxIssues = issues.filter(i => i.severity === 'ux').length;
    
    const lines = [
      `执行了 ${total} 个测试步骤`,
      `成功: ${passed}, 失败: ${failed}`,
      `耗时: ${(result.totalDuration / 1000).toFixed(1)}s`
    ];

    if (blockers > 0) {
      lines.push(`⚠️ 发现 ${blockers} 个阻断性问题`);
    }
    if (uxIssues > 0) {
      lines.push(`📌 发现 ${uxIssues} 个 UX 问题`);
    }

    return lines.join('\n');
  }

  /**
   * 打印报告到控制台
   */
  printReport(report: TestReport): void {
    console.log('');
    console.log(chalk.bold('═══════════════════════════════════════════════'));
    console.log(chalk.bold('              GhostFlow Test Report'));
    console.log(chalk.bold('═══════════════════════════════════════════════'));
    console.log('');
    
    console.log(chalk.cyan('URL: ') + report.url);
    console.log(chalk.cyan('Requirement: ') + report.requirement);
    console.log(chalk.cyan('Generated: ') + report.generatedAt.toISOString());
    console.log('');

    // 状态
    if (report.status === 'passed') {
      console.log(chalk.green.bold('✅ STATUS: PASSED'));
    } else {
      console.log(chalk.red.bold('❌ STATUS: FAILED'));
    }
    console.log('');

    // 摘要
    console.log(chalk.bold('📋 Summary:'));
    console.log(report.summary);
    console.log('');

    // 执行步骤详情
    console.log(chalk.bold('📝 Step Results:'));
    for (let i = 0; i < report.executionResult.results.length; i++) {
      const result = report.executionResult.results[i];
      const icon = result.status === 'success' ? '✓' : '✗';
      const color = result.status === 'success' ? chalk.green : chalk.red;
      
      console.log(
        color(`  ${icon} Step ${i + 1}: ${result.step.description || result.step.action}`) +
        chalk.gray(` (${result.duration}ms)`)
      );
      
      if (result.error) {
        console.log(chalk.red(`      Error: ${result.error}`));
      }
    }
    console.log('');

    // 问题列表
    if (report.issues.length > 0) {
      console.log(chalk.bold('⚠️ 发现问题:'));
      for (const issue of report.issues) {
        const severityIcon = issue.severity === 'blocker' ? '🔴' : 
                            issue.severity === 'ux' ? '🟡' : '🔵';
        const severityLabel = issue.severity === 'blocker' ? '阻断' : 'UX';
        console.log(`  ${severityIcon} [${severityLabel}] ${issue.message}`);
        console.log(chalk.gray(`      步骤: ${issue.step.description || issue.step.action}`));
        if (issue.screenshot) {
          console.log(chalk.gray(`      截图: ${issue.screenshot}`));
        }
      }
    } else {
      console.log(chalk.green('✨ 没有发现问题！'));
    }

    console.log('');
    console.log(chalk.bold('═══════════════════════════════════════════════'));
  }
}
