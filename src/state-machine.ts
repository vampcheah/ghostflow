/**
 * GhostFlow State Machine
 * 简单状态机实现，控制任务执行状态
 */

import type { TaskStatus } from './lib/types/index.js';

export class StateMachine {
  private status: TaskStatus = 'idle';
  private error: Error | null = null;

  /**
   * 有效的状态转换规则
   */
  private readonly validTransitions: Record<TaskStatus, TaskStatus[]> = {
    idle: ['running'],
    running: ['done', 'failed'],
    done: ['idle'],     // 允许重置
    failed: ['idle']    // 允许重置
  };

  /**
   * 获取当前状态
   */
  getStatus(): TaskStatus {
    return this.status;
  }

  /**
   * 获取错误信息（如果有）
   */
  getError(): Error | null {
    return this.error;
  }

  /**
   * 检查是否可以转换到目标状态
   */
  canTransitionTo(target: TaskStatus): boolean {
    return this.validTransitions[this.status].includes(target);
  }

  /**
   * 转换到目标状态
   * @throws 如果状态转换无效
   */
  transitionTo(target: TaskStatus, error?: Error): void {
    if (!this.canTransitionTo(target)) {
      throw new Error(
        `Invalid state transition: ${this.status} → ${target}`
      );
    }

    this.status = target;
    this.error = error ?? null;
  }

  /**
   * 开始执行
   */
  start(): void {
    this.transitionTo('running');
  }

  /**
   * 完成执行
   */
  complete(): void {
    this.transitionTo('done');
  }

  /**
   * 执行失败
   */
  fail(error: Error): void {
    this.error = error;
    this.transitionTo('failed', error);
  }

  /**
   * 重置状态机
   */
  reset(): void {
    this.status = 'idle';
    this.error = null;
  }

  /**
   * 是否正在运行
   */
  isRunning(): boolean {
    return this.status === 'running';
  }

  /**
   * 是否已完成（成功或失败）
   */
  isCompleted(): boolean {
    return this.status === 'done' || this.status === 'failed';
  }

  /**
   * 是否成功完成
   */
  isSuccessful(): boolean {
    return this.status === 'done';
  }
}
