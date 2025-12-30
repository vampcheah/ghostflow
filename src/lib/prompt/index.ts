/**
 * GhostFlow Prompt Module
 * Reads and processes prompt templates in .md format
 */

import { systemPrompt } from './system-prompt.js';
import { userPromptTemplate } from './user-prompt.js';
import { iterativeSystemPrompt } from './iterative-system-prompt.js';
import { iterativeUserPromptTemplate } from './iterative-user-prompt.js';
import { summarySystemPrompt } from './summary-system-prompt.js';
import { summaryUserPromptTemplate } from './summary-user-prompt.js';
import type { AccessibilityNode, DomSummary, StepHistory, ExecutionResult } from '../types/index.js';

/**
 * Get system prompt
 */
export function getSystemPrompt(): string {
  return systemPrompt;
}

/**
 * Get and fill user prompt template
 */
export function getUserPrompt(domSummary: DomSummary, requirement: string): string {
  const template = userPromptTemplate;
  
  // Prefer using accessibilityTree (saves tokens)
  let pageStructure: string;
  
  if (domSummary.accessibilityTree) {
    pageStructure = formatAccessibilityTree(domSummary.accessibilityTree);
  } else {
    pageStructure = domSummary.elements.map(el => {
      const parts = [el.tag];
      if (el.text) parts.push(`text="${el.text}"`);
      if (el.placeholder) parts.push(`placeholder="${el.placeholder}"`);
      if (el.type) parts.push(`type="${el.type}"`);
      if (el.ariaLabel) parts.push(`aria-label="${el.ariaLabel}"`);
      parts.push(`selector="${el.selector}"`);
      return `- ${parts.join(', ')}`;
    }).join('\n');
  }

  // Replace template placeholders
  return template
    .replace('{{title}}', domSummary.title)
    .replace('{{url}}', domSummary.url)
    .replace('{{pageStructure}}', pageStructure)
    .replace('{{requirement}}', requirement);
}

/**
 * Format AccessibilityNode into compact YAML format
 */
export function formatAccessibilityTree(node: AccessibilityNode, indent: number = 0): string {
  const prefix = '  '.repeat(indent);
  let line = `${prefix}- ${node.role}`;
  
  if (node.name) {
    line += ` "${node.name}"`;
  }
  
  // Add important attributes
  const attrs: string[] = [];
  if (node.focused) attrs.push('focused');
  if (node.disabled) attrs.push('disabled');
  if (node.checked) attrs.push('checked');
  if (attrs.length > 0) {
    line += ` [${attrs.join(' ')}]`;
  }
  
  const lines = [line];
  
  // Recursively process child nodes (limit depth to save tokens)
  if (node.children && indent < 3) {
    for (const child of node.children) {
      lines.push(formatAccessibilityTree(child, indent + 1));
    }
  }
  
  return lines.join('\n');
}

// ============================================
// Iterative Mode Prompts
// ============================================

/**
 * Get iterative mode system prompt
 */
export function getIterativeSystemPrompt(): string {
  return iterativeSystemPrompt;
}

/**
 * Get iterative mode user prompt
 */
export function getIterativeUserPrompt(
  domSummary: DomSummary,
  requirement: string,
  history: StepHistory[]
): string {
  const template = iterativeUserPromptTemplate;
  
  // Format history steps
  let historyStr: string;
  if (history.length === 0) {
    historyStr = '(No steps executed yet)';
  } else {
    historyStr = history.map((h, i) => {
      const status = h.result === 'success' ? '✓' : '✗';
      const desc = h.step.description || h.step.action;
      const error = h.error ? ` (Error: ${h.error})` : '';
      return `${i + 1}. ${status} ${desc}${error}`;
    }).join('\n');
  }

  // Format page structure
  let pageStructure = 'Interactive Elements List:\n';
  
  if (domSummary.elements && domSummary.elements.length > 0) {
    pageStructure += domSummary.elements.map(el => {
      // Format: [ID] <Role> "Text" (extra info)
      let desc = `[${el.id}] <${el.role || el.tag}>`;
      
      const content = el.text || el.ariaLabel || el.placeholder;
      if (content) {
        // Remove extra whitespace
        const cleanContent = content.replace(/\s+/g, ' ').trim();
        desc += ` "${cleanContent}"`;
      }
      
      const extras: string[] = [];
      if (el.type && el.type !== 'text') extras.push(`type=${el.type}`);
      if (el.selector.startsWith('#')) extras.push(`id=${el.selector.slice(1)}`);
      
      if (extras.length > 0) {
        desc += ` (${extras.join(', ')})`;
      }
      
      if (el.container) {
        desc += ` [In ${el.container}]`;
      }
      return desc;
    }).join('\n');
  } else {
    pageStructure += '(No interactive elements found)';
  }

  // Optionally append accessibilityTree as reference
  if (domSummary.accessibilityTree) {
     pageStructure += '\n\nFull Accessibility Tree (Reference Only):\n' + 
                      formatAccessibilityTree(domSummary.accessibilityTree);
  }

  return template
    .replace('{{requirement}}', requirement)
    .replace('{{history}}', historyStr)
    .replace('{{title}}', domSummary.title)
    .replace('{{url}}', domSummary.url)
    .replace('{{pageStructure}}', pageStructure);
}

// ============================================
// Result Summary Prompts
// ============================================

/**
 * Get summary mode system prompt
 */
export function getSummarySystemPrompt(): string {
  return summarySystemPrompt;
}

/**
 * Get and fill summary mode user prompt template
 */
export function getSummaryUserPrompt(result: ExecutionResult): string {
  const template = summaryUserPromptTemplate;
  
  const successCount = result.results.filter(r => r.status === 'success').length;
  const failedCount = result.results.filter(r => r.status === 'failed').length;
  const skippedCount = result.results.filter(r => r.status === 'skipped').length;
  
  const stepsDetail = result.results.map((r, i) => {
    const statusEmoji = r.status === 'success' ? '✅' : r.status === 'failed' ? '❌' : '⏭️';
    let detail = `${i + 1}. ${statusEmoji} [${r.step.action}] ${r.step.description || r.step.selector || ''} (${r.duration}ms)`;
    if (r.error) {
      detail += `\n   Error: ${r.error}`;
    }
    return detail;
  }).join('\n');

  return template
    .replace('{{name}}', result.plan.name)
    .replace('{{description}}', result.plan.description || 'None')
    .replace('{{totalSteps}}', result.plan.steps.length.toString())
    .replace('{{startTime}}', result.startTime.toISOString())
    .replace('{{endTime}}', result.endTime.toISOString())
    .replace('{{totalDuration}}', result.totalDuration.toString())
    .replace('{{successCount}}', successCount.toString())
    .replace('{{failedCount}}', failedCount.toString())
    .replace('{{skippedCount}}', skippedCount.toString())
    .replace('{{stepsDetail}}', stepsDetail);
}
