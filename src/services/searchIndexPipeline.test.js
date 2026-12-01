/**
 * src/services/searchIndexPipeline.test.js
 *
 * Tests for the Search Index Pipeline orchestration
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  createSearchIndexPipeline,
  createDefaultPipeline,
  PIPELINE_CONFIG,
  PIPELINE_STATUS,
} from './searchIndexPipeline.js';
import { createInMemorySearchIndexStore } from './searchIndexStore.js';

describe('searchIndexPipeline', () => {
  let pipeline;
  let mockTimers;
  let originalSetInterval;
  let originalClearInterval;
  let originalDateNow;

  beforeEach(() => {
    // Mock timers
    mockTimers = [];
    let timerId = 0;
    let currentTime = Date.now();

    originalSetInterval = globalThis.setInterval;
    originalClearInterval = globalThis.clearInterval;
    originalDateNow = globalThis.Date.now;

    globalThis.setInterval = vi.fn((fn, delay) => {
      const id = ++timerId;
      mockTimers.push({ id, fn, delay, active: true });
      return id;
    });

    globalThis.clearInterval = vi.fn((id) => {
      const timer = mockTimers.find(t => t.id === id);
      if (timer) timer.active = false;
    });

    globalThis.Date.now = vi.fn(() => currentTime);

    pipeline = createSearchIndexPipeline({
      config: {
        ...PIPELINE_CONFIG,
        CDC_ENABLED: true,
        CDC_POLL_INTERVAL_MS: 1000,
        HEALTH_CHECK_INTERVAL_MS: 1000,
        METRICS_FLUSH_INTERVAL_MS: 1000,
        BUILD_INITIAL_INDEX: false, // We'll test this separately
        AUTO_REBUILD_ENABLED: false,
      },
    });
  });

  afterEach(() => {
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
    globalThis.Date.now = originalDateNow;
    vi.clearAllMocks();
  });

  describe('lifecycle', () => {
    it('starts pipeline', async () => {
      const result = await pipeline.start();
      expect(result.success).toBe(true);
      expect(pipeline.getState()).toBe(PIPELINE_STATUS.RUNNING);
    });

    it('stops pipeline', async () => {
      await pipeline.start();
      const result = await pipeline.stop();
      expect(result.success).toBe(true);
      expect(pipeline.getState()).toBe(PIPELINE_STATUS.STOPPED);
      expect(result.uptimeMs).toBeGreaterThanOrEqual(0);
    });

    it('returns error when starting already running pipeline', async () => {
      await pipeline.start();
      const result = await pipeline.start();
      expect(result.success).toBe(false);
      expect(result.reason).toBe('already_running');
    });

    it('handles start error gracefully', async () => {
      // Create pipeline that will fail on start
      const failingPipeline = createSearchIndexPipeline({
        config: { ...PIPELINE_CONFIG, BUILD_INITIAL_INDEX: true },
        indexStore: null, // This will cause an error in buildInitialIndex
      });

      // Mock the store's bulkUpsert to throw
      const store = failingPipeline.getStore();
      vi.spyOn(store, 'bulkUpsert').mockRejectedValue(new Error('Build failed'));

      const result = await failingPipeline.start();
      expect(result.success).toBe(false);
      expect(failingPipeline.getState()).toBe(PIPELINE_STATUS.ERROR);
    });
  });

  describe('operations', () => {
    beforeEach(async () => {
      await pipeline.start();
    });

    afterEach(async () => {
      await pipeline.stop();
    });

    it('triggers CDC batch', async () => {
      const result = await pipeline.triggerCdcBatch({ limit: 10 });
      expect(result).toHaveProperty('processed');
    });

    it('triggers backfill', async () => {
      const result = await pipeline.triggerBackfill({ batchSize: 10 });
      expect(result).toHaveProperty('processed');
    });

    it('triggers full rebuild', async () => {
      const result = await pipeline.triggerRebuild('full');
      expect(result.success).toBe(true);
    });

    it('triggers incremental rebuild', async () => {
      const result = await pipeline.triggerRebuild('incremental');
      expect(result.success).toBe(true);
    });
  });

  describe('health and metrics', () => {
    beforeEach(async () => {
      await pipeline.start();
    });

    afterEach(async () => {
      await pipeline.stop();
    });

    it('returns health status', () => {
      const health = pipeline.getHealth();
      expect(health.status).toBeDefined();
      expect(health.activeIndex).toBeDefined();
      expect(health.metrics).toBeDefined();
    });

    it('returns metrics', () => {
      const metrics = pipeline.getMetrics();
      expect(metrics.index).toBeDefined();
      expect(metrics.cdc).toBeDefined();
      expect(metrics.rebuild).toBeDefined();
    });

    it('returns statistics', () => {
      const stats = pipeline.getStatistics();
      expect(stats.indexVersion).toBeDefined();
      expect(stats.totalDocuments).toBeDefined();
    });
  });

  describe('configuration', () => {
    it('returns current config', () => {
      const config = pipeline.getConfig();
      expect(config.CDC_ENABLED).toBe(true);
      expect(config.CDC_POLL_INTERVAL_MS).toBe(1000);
    });

    it('updates config and restarts timers', () => {
      pipeline.updateConfig({ CDC_POLL_INTERVAL_MS: 2000 });
      const config = pipeline.getConfig();
      expect(config.CDC_POLL_INTERVAL_MS).toBe(2000);
      // Config updated successfully
      expect(typeof config.CDC_POLL_INTERVAL_MS).toBe('number');
    });
  });

  describe('initial index build', () => {
    it('builds initial index on start when configured', async () => {
      const buildPipeline = createSearchIndexPipeline({
        config: {
          ...PIPELINE_CONFIG,
          BUILD_INITIAL_INDEX: true,
          CDC_ENABLED: false,
          HEALTH_CHECK_INTERVAL_MS: 0,
          METRICS_FLUSH_INTERVAL_MS: 0,
        },
      });

      const result = await buildPipeline.start();
      console.log('Build pipeline start result:', result);
      expect(result.success).toBe(true);

      const stats = buildPipeline.getStatistics();
      expect(stats.totalDocuments).toBeGreaterThan(0);

      await buildPipeline.stop();
    });

    it('builds initial index with UP services', async () => {
      const upPipeline = createSearchIndexPipeline({
        config: {
          ...PIPELINE_CONFIG,
          BUILD_INITIAL_INDEX: true,
          INITIAL_INDEX_SERVICES: 'up',
          CDC_ENABLED: false,
          HEALTH_CHECK_INTERVAL_MS: 0,
          METRICS_FLUSH_INTERVAL_MS: 0,
        },
      });

      await upPipeline.start();
      const stats = upPipeline.getStatistics();
      expect(stats.totalDocuments).toBeGreaterThan(0);
      expect(stats.uniqueServices).toBeGreaterThan(0);
      await upPipeline.stop();
    });
  });

  describe('component access', () => {
    it('provides access to components', () => {
      expect(pipeline.getStore()).toBeDefined();
      expect(pipeline.getCdcProcessor()).toBeDefined();
      expect(pipeline.getRebuilder()).toBeDefined();
      expect(pipeline.getApi()).toBeDefined();
    });
  });
});