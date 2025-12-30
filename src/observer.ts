/**
 * GhostFlow Observer
 * Page Perception Layer: Extracts interactive DOM summaries and generates LLM-friendly page descriptions.
 */

import type { Page } from 'playwright';
import type { DomSummary, InteractiveElement, AccessibilityNode } from './lib/types/index.js';

export class Observer {
  /**
   * Extract summary of interactive elements from the page
   * Uses Playwright ariaSnapshot API (1.49+) for semantic page structure
   */
  async extractDomSummary(page: Page): Promise<DomSummary> {
    const title = await page.title();
    const url = page.url();

    // extractInteractiveElements now assigns IDs
    const elements = await this.extractInteractiveElements(page);

    // Build ID -> Selector mapping
    const idMap: Record<number, string> = {};
    for (const el of elements) {
      idMap[el.id] = el.selector;
    }

    // Use Playwright 1.49+ ariaSnapshot API
    // Get ARIA snapshot of the entire page (YAML formatted string)
    let ariaSnapshotYaml = ''; 
    try {
        ariaSnapshotYaml = await page.locator('body').ariaSnapshot();
    } catch (e) {
        // Fallback handling
    }
    
    // Parse YAML string into our AccessibilityNode structure
    const accessibilityTree = ariaSnapshotYaml ? this.parseAriaSnapshot(ariaSnapshotYaml) : undefined;
    
    // Build name -> selector mapping table
    const selectorMap: Record<string, string> = {};
    if (accessibilityTree) {
      await this.buildSelectorMap(page, accessibilityTree, selectorMap);
    }

    // Extract main text content
    const textContent = await page.evaluate(() => {
      const mainContent = document.querySelector('main, article, [role="main"]');
      const target = mainContent || document.body;
      
      // Remove script and style content
      const clone = target.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('script, style, noscript').forEach(el => el.remove());
      
      return clone.innerText.slice(0, 2000);
    });

    return {
      title,
      url,
      accessibilityTree,
      selectorMap,
      idMap,
      elements,
      textContent
    };
  }

  /**
   * Parse YAML string returned by ariaSnapshot into AccessibilityNode structure
   * ariaSnapshot returns formats like:
   * - button "Submit"
   * - textbox "Email" [focused]
   * - navigation:
   *   - link "Home"
   *   - link "About"
   */
  private parseAriaSnapshot(yaml: string): AccessibilityNode {
    const lines = yaml.split('\n').filter(line => line.trim());
    const root: AccessibilityNode = { role: 'WebArea', children: [] };
    
    const parseNodes = (lines: string[], startIndent: number): AccessibilityNode[] => {
      const nodes: AccessibilityNode[] = [];
      let i = 0;
      
      while (i < lines.length) {
        const line = lines[i];
        const indent = line.search(/\S/);
        
        if (indent < startIndent) break;
        if (indent > startIndent) {
          i++;
          continue;
        }
        
        const content = line.trim();
        
        // Parse format: "- role "name" [attributes]" or "- role:"
        const match = content.match(/^-\s+(\w+)(?:\s+"([^"]*)")?(?:\s+\[([^\]]*)\])?:?$/);
        if (match) {
          const node: AccessibilityNode = {
            role: match[1],
            name: match[2] || undefined
          };
          
          // Parse attributes like [focused], [disabled], [checked=true]
          if (match[3]) {
            const attrs = match[3].split(/\s+/);
            for (const attr of attrs) {
              if (attr === 'focused') node.focused = true;
              else if (attr === 'disabled') node.disabled = true;
              else if (attr.startsWith('checked')) node.checked = true;
              else if (attr.startsWith('pressed')) node.pressed = true;
            }
          }
          
          // If line ends with ":", look for children
          if (content.endsWith(':')) {
            const childLines: string[] = [];
            let j = i + 1;
            while (j < lines.length && lines[j].search(/\S/) > indent) {
              childLines.push(lines[j]);
              j++;
            }
            if (childLines.length > 0) {
              node.children = parseNodes(childLines, indent + 2);
            }
            i = j;
          } else {
            i++;
          }
          
          nodes.push(node);
        } else {
          i++;
        }
      }
      
      return nodes;
    };
    
    root.children = parseNodes(lines, 0);
    return root;
  }

  /**
   * Recursively build name -> selector mapping table
   * Use role + name combination as the key
   */
  private async buildSelectorMap(
    page: Page, 
    node: AccessibilityNode, 
    map: Record<string, string>
  ): Promise<void> {
    // Build mapping only for nodes with names and interactive roles
    const interactiveRoles = [
      'button', 'link', 'textbox', 'checkbox', 'radio', 
      'combobox', 'menuitem', 'tab', 'switch', 'searchbox'
    ];

    if (node.name && interactiveRoles.includes(node.role)) {
      const key = `${node.role}:${node.name}`;
      
      // Try to locate via getByRole and retrieve selector
      try {
        const locator = page.getByRole(node.role as any, { name: node.name });
        const count = await locator.count();
        
        if (count === 1) {
          // Unique match, can use role + name directly
          map[key] = `role=${node.role}[name="${node.name}"]`;
        } else if (count > 1) {
          // Multiple matches, use first
          map[key] = `role=${node.role}[name="${node.name}"] >> nth=0`;
        }
      } catch {
        // Locate failed, skip
      }
    }

    // Recursively process children
    if (node.children) {
      for (const child of node.children) {
        await this.buildSelectorMap(page, child, map);
      }
    }
  }

  /**
   * Extract interactive elements (maintains backward compatibility)
   */
  private async extractInteractiveElements(page: Page): Promise<InteractiveElement[]> {
    return await page.evaluate(() => {
      const interactiveSelectors = [
        'a[href]',
        'button',
        'input',
        'textarea',
        'select',
        '[role="button"]',
        '[role="link"]',
        '[role="textbox"]',
        '[role="checkbox"]',
        '[role="radio"]',
        '[onclick]',
        '[tabindex]:not([tabindex="-1"])'
      ];

      const extractedElements: InteractiveElement[] = [];
      const seen = new Set<Element>();
      let idCounter = 1;

      for (const selector of interactiveSelectors) {
        const nodes = document.querySelectorAll(selector);
        
        for (const node of nodes) {
          if (seen.has(node)) continue;
          seen.add(node);

          const style = window.getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden') continue;

          const rect = node.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;

          const element = node as HTMLElement;
          const uniqueSelector = generateSelector(element);
          
          // New: Detect belonging container (Modal/Overlay)
          const container = getContainerInfo(element);

          // Get meaningful labels/roles
          let role = element.getAttribute('role');
          if (!role) {
             if (element.tagName === 'A') role = 'link';
             else if (element.tagName === 'BUTTON') role = 'button';
             else if (element.tagName === 'INPUT') role = element.getAttribute('type') || 'input';
             else role = element.tagName.toLowerCase();
          }

          extractedElements.push({
            id: idCounter++,
            tag: element.tagName.toLowerCase(),
            selector: uniqueSelector,
            text: element.innerText?.trim().slice(0, 100) || undefined,
            placeholder: element.getAttribute('placeholder') || undefined,
            type: element.getAttribute('type') || undefined,
            role: role || undefined,
            ariaLabel: element.getAttribute('aria-label') || undefined,
            container: container || undefined
          });
        }
      }

      function getContainerInfo(el: HTMLElement): string | null {
        let current: HTMLElement | null = el.parentElement;
        while (current) {
          const role = current.getAttribute('role');
          const className = current.className || '';
          const id = current.id || '';
          
          if (role === 'dialog' || role === 'alertdialog') return 'Modal';
          if (typeof className === 'string' && (
              className.toLowerCase().includes('modal') || 
              className.toLowerCase().includes('overlay') || 
              className.toLowerCase().includes('popup') ||
              className.toLowerCase().includes('dialog')
          )) {
            return className.toLowerCase().includes('modal') ? 'Modal' : 'Overlay';
          }
          if (typeof id === 'string' && (
              id.toLowerCase().includes('modal') || 
              id.toLowerCase().includes('overlay')
          )) {
            return 'Overlay';
          }
          current = current.parentElement;
        }
        return null;
      }

      function generateSelector(el: HTMLElement): string {
        // Clear path strategy to ensure uniqueness
        // ID preferred
        if (el.id) return `#${el.id}`;
        
        // testid
        const testId = el.getAttribute('data-testid');
        if (testId) return `[data-testid="${testId}"]`;
        
        // Use aria-label if it looks unique
        const ariaLabel = el.getAttribute('aria-label');
        if (ariaLabel && document.querySelectorAll(`[aria-label="${ariaLabel}"]`).length === 1) {
            return `[aria-label="${ariaLabel}"]`;
        }

        // Default fallback to css path generation logic
        const path: string[] = [];
        let current: HTMLElement | null = el;
        while (current && current.nodeType === Node.ELEMENT_NODE) {
            let selector = current.tagName.toLowerCase();
            if (current.id) {
                selector += `#${current.id}`;
                path.unshift(selector);
                break;
            } else {
                let sibling = current;
                let nth = 1;
                while (sibling = sibling.previousElementSibling as HTMLElement) {
                    if (sibling.tagName.toLowerCase() === selector) nth++;
                }
                if (nth !== 1) selector += `:nth-of-type(${nth})`;
            }
            path.unshift(selector);
            current = current.parentElement;
        }
        return path.join(' > ');
      }

      return extractedElements;
    });
  }

  /**
   * Format DOM summary into LLM-friendly text
   */
  formatForLLM(summary: DomSummary): string {
    const lines: string[] = [
      `# Page: ${summary.title}`,
      `URL: ${summary.url}`,
      '',
      '## Interactive Elements List:',
      'Select an element by its ID (e.g. 1).',
      ''
    ];

    for (const el of summary.elements) {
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
      
      lines.push(desc);
    }

    lines.push('', '## Page Content Preview:', '', summary.textContent);

    return lines.join('\n');
  }
}
