/**
 * Screenshot Manager
 * Provides page screenshot capabilities for vision LLMs
 */

import { Page } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';

export interface ScreenshotResult {
  /** Screenshot file path */
  path: string;
  /** Base64 encoding (for sending to LLM) */
  base64: string;
  /** Screenshot timestamp */
  timestamp: Date;
}

export interface ScreenshotConfig {
  /** Screenshot output directory */
  outputDir?: string;
  /** Whether to capture full page */
  fullPage?: boolean;
  /** Image quality (jpeg only) */
  quality?: number;
}

export class ScreenshotManager {
  private outputDir: string;
  private fullPage: boolean;

  constructor(config: ScreenshotConfig = {}) {
    const baseDir = config.outputDir || './screenshots';
    this.fullPage = config.fullPage ?? false;

    // Create session subfolder based on start time, format: YYMMDD-HHii
    const now = new Date();
    const sessionFolder = this.formatSessionFolder(now);
    this.outputDir = path.join(baseDir, sessionFolder);

    // Ensure output directory exists
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  /**
   * Get current screenshot output directory
   */
  public getOutputDir(): string {
    return this.outputDir;
  }

  /**
   * Format session folder name
   * @param date Date object
   * @returns String in YYMMDD-HHii format
   */
  private formatSessionFolder(date: Date): string {
    const yy = String(date.getFullYear()).slice(-2);
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const ii = String(date.getMinutes()).padStart(2, '0');
    return `${yy}${mm}${dd}-${hh}${ii}`;
  }

  /**
   * Capture current page
   * @param page Playwright Page object
   * @param name Screenshot name (without extension)
   * @returns Screenshot result, including path and base64
   */
  async capture(page: Page, name: string): Promise<ScreenshotResult> {
    const filename = `${name}-${Date.now()}.png`;
    const filepath = path.join(this.outputDir, filename);

    // Capture screenshot and save to file
    const buffer = await page.screenshot({
      path: filepath,
      fullPage: this.fullPage,
      animations: 'disabled', // Disable animations for stable screenshot
      type: 'png'
    });

    // Generate base64 encoding
    const base64 = buffer.toString('base64');

    return {
      path: filepath,
      base64,
      timestamp: new Date()
    };
  }

  /**
   * Capture page viewport area (for vision LLM)
   * Returns a resized or clipped screenshot to save tokens
   */
  async captureForVLM(page: Page, name: string): Promise<ScreenshotResult> {
    const filename = `${name}-vlm-${Date.now()}.png`;
    const filepath = path.join(this.outputDir, filename);

    // Get current viewport size
    const viewport = page.viewportSize();
    
    // Capture viewport area
    const buffer = await page.screenshot({
      path: filepath,
      fullPage: false, // Viewport only
      animations: 'disabled',
      type: 'png',
      clip: viewport ? {
        x: 0,
        y: 0,
        width: viewport.width,
        height: viewport.height
      } : undefined
    });

    const base64 = buffer.toString('base64');

    return {
      path: filepath,
      base64,
      timestamp: new Date()
    };
  }

  /**
   * Clean up old screenshots
   * @param maxAge Maximum retention time in milliseconds
   */
  async cleanup(maxAge: number = 3600000): Promise<number> {
    const now = Date.now();
    let cleaned = 0;

    const files = fs.readdirSync(this.outputDir);
    for (const file of files) {
      const filepath = path.join(this.outputDir, file);
      const stat = fs.statSync(filepath);
      
      if (now - stat.mtimeMs > maxAge) {
        fs.unlinkSync(filepath);
        cleaned++;
      }
    }

    return cleaned;
  }
}
