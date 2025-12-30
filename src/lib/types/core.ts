/**
 * GhostFlow CLI Core Types
 * 所有核心类型定义
 */

import { z } from 'zod';

// ============================================
// 状态机类型
// ============================================

export type TaskStatus = 'idle' | 'running' | 'failed' | 'done';

// ============================================
// 测试步骤类型
// ============================================

export const TestActionSchema = z.enum([
  'click',
  'input',
  'wait',
  'assert',
  'scroll',
  'hover',
  'navigate'
]);

export type TestAction = z.infer<typeof TestActionSchema>;


export const TestStepSchema = z.object({
  action: TestActionSchema,
  selector: z.string().nullable().optional(),
  elementId: z.number().nullable().optional(), // 新增：支持通过 ID 引用元素
  value: z.string().nullable().optional(),
  timeout: z.number().optional(),
  description: z.string().optional()
});

export type TestStep = z.infer<typeof TestStepSchema>;

// ============================================
// 测试计划类型
// ============================================

export const TestPlanSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(TestStepSchema)
});

export type TestPlan = z.infer<typeof TestPlanSchema> & {
  usage?: TokenUsage;
};

// ============================================
// 执行结果类型
// ============================================

export type StepResultStatus = 'success' | 'failed' | 'skipped';

export interface StepResult {
  step: TestStep;
  status: StepResultStatus;
  error?: string;
  screenshot?: string;
  duration: number;
}

export interface ExecutionResult {
  plan: TestPlan;
  results: StepResult[];
  totalDuration: number;
  startTime: Date;
  endTime: Date;
}

// ============================================
// 问题分级类型
 // ============================================

export type IssueSeverity = 'blocker' | 'ux' | 'suggestion';

export interface Issue {
  severity: IssueSeverity;
  step: TestStep;
  message: string;
  screenshot?: string;
}

// ============================================
// 报告类型
// ============================================

export interface TestReport {
  url: string;
  requirement: string;
  status: 'passed' | 'failed';
  summary: string;
  executionResult: ExecutionResult;
  issues: Issue[];
  generatedAt: Date;
}

// ============================================
// Accessibility 类型
// ============================================

/**
 * Accessibility 节点类型
 * 对应 Playwright accessibility.snapshot() 返回的结构
 */
export interface AccessibilityNode {
  role: string;
  name?: string;
  value?: string;
  description?: string;
  focused?: boolean;
  disabled?: boolean;
  checked?: boolean | 'mixed';
  pressed?: boolean | 'mixed';
  level?: number;
  children?: AccessibilityNode[];
  // 扩展字段：用于执行时映射回 DOM
  selector?: string;
}

// ============================================
// DOM 摘要类型
// ============================================
export interface InteractiveElement {
  id: number;
  tag: string;
  selector: string;
  text?: string;
  placeholder?: string;
  type?: string;
  role?: string;
  ariaLabel?: string;
  container?: string; // 新增：所属容器（如 Modal, Overlay）
}


/**
 * 页面 DOM 摘要
 * 用于向 LLM 描述页面结构和可交互元素
 */
export interface DomSummary {
  title: string;
  url: string;
  /** Accessibility tree - 用于 LLM 理解页面结构 */
  accessibilityTree?: AccessibilityNode;
  /** name→selector 映射表 - 用于将 LLM 输出映射回 CSS selector */
  selectorMap?: Record<string, string>;
  /** ID→selector 映射表 - 用于 ID 模式 */
  idMap: Record<number, string>;
  /** 旧版：可交互元素列表 (backwards compatibility) */
  elements: InteractiveElement[];
  /** 页面文本内容预览 */
  textContent: string;
  /** 页面截图 base64（用于视觉 LLM） */
  screenshot?: string;
  /** 是否存在 Modal/Dialog 遮挡层 */
  hasModal?: boolean;
  /** 页面加载状态 */
  pageLoadState?: 'loading' | 'complete';
}

// ============================================
// 单步规划类型 (Iterative Mode)
// ============================================

export const SingleStepResponseSchema = z.object({
  reasoning: z.string().optional(),
  done: z.boolean(),
  reason: z.string().optional(),
  step: TestStepSchema.optional()
});

export type SingleStepResponse = z.infer<typeof SingleStepResponseSchema> & {
  usage?: TokenUsage;
};

export interface StepHistory {
  step: TestStep;
  result: StepResultStatus;
  error?: string;
}

// ============================================
// Token 使用量类型
// ============================================

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

// ============================================
// LLM 抽象接口
// ============================================

export interface LLMProvider {
  generatePlan(domSummary: DomSummary, requirement: string): Promise<TestPlan>;
  generateNextStep?(
    domSummary: DomSummary,
    requirement: string,
    history: StepHistory[]
  ): Promise<SingleStepResponse>;
  summarizeResult?(result: ExecutionResult): Promise<string>;
}
