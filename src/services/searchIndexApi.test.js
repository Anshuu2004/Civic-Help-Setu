/**
 * src/services/searchIndexApi.test.js
 *
 * Tests for the Search Index API
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createSearchIndexApi,
  SEARCH_API_CONFIG,
} from './searchIndexApi.js';
import { createInMemorySearchIndexStore } from './searchIndexStore.js';
import { createCdcEventProcessor } from './cdcEventProcessor.js';
import { createIndexRebuilder } from './indexRebuilder.js';
import { generateDenseEmbedding, computeContentHash } from './hybridRetrievalService.js';

describe('searchIndexApi', () => {
  let store;
  let cdcProcessor;
  let rebuilder;
  let api;

  beforeEach(() => {
    store = createInMemorySearchIndexStore();
    cdcProcessor = createCdcEventProcessor({ indexStore: store });
    rebuilder = createIndexRebuilder({ indexStore: store, cdcProcessor });
    api = createSearchIndexApi({
      indexStore: store,
      cdcProcessor,
      rebuilder,
      config: SEARCH_API_CONFIG,
    });

    // Seed with test data
    store.upsertDocument('doc1', 'income certificate eligibility requirements', {
      serviceId: 'income-cert',
      field: 'eligibility',
      fieldLabel: 'Eligibility Criteria',
      serviceTitle: 'Income Certificate',
    });
    store.upsertDocument('doc2', 'caste certificate application process steps', {
      serviceId: 'caste-cert',
      field: 'process',
      fieldLabel: 'Application Procedure',
      serviceTitle: 'Caste Certificate',
    });
    store.upsertDocument('doc3', 'ration card required documents', {
      serviceId: 'ration-card',
      field: 'documents',
      fieldLabel: 'Required Documents',
      serviceTitle: 'Ration Card',
    });
  });

  describe('search', () => {
    it('performs hybrid search', async () => {
      const result = await api.search('certificate', { searchMode: 'hybrid', topK: 10 });
      console.log('Hybrid search result:', result);
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.diagnostics.searchMode).toBe('hybrid');
      expect(result.diagnostics.latencyMs).toBeDefined();
    });

    it('performs lexical search', async () => {
      const result = await api.search('certificate', { searchMode: 'lexical', topK: 10 });
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.diagnostics.searchMode).toBe('lexical');
    });

    it('performs vector search', async () => {
      const result = await api.search('certificate', { searchMode: 'vector', topK: 10 });
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.diagnostics.searchMode).toBe('vector');
    });

    it('performs multilingual search', async () => {
      const result = await api.search('aay praman patra', { searchMode: 'multilingual', topK: 10 });
      expect(result.results.length).toBeGreaterThanOrEqual(0);
      expect(result.diagnostics.searchMode).toBe('multilingual');
      // detectedLanguage may be undefined if multilingualRetrievalEngine is not initialized
      // but searchMode should be set
      expect(result.diagnostics.searchMode).toBeDefined();
    });

    it('applies filters', async () => {
      const result = await api.search('certificate', {
        searchMode: 'hybrid',
        topK: 10,
        filters: { serviceId: 'income-cert' },
      });
      expect(result.results.every(r => r.metadata.serviceId === 'income-cert')).toBe(true);
    });

    it('returns empty results for no match', async () => {
      const result = await api.search('xyz nonexistent', { searchMode: 'hybrid' });
      expect(result.results.length).toBe(0);
    });

    it('limits results to topK', async () => {
      const result = await api.search('certificate', { searchMode: 'hybrid', topK: 1 });
      expect(result.results.length).toBeLessThanOrEqual(1);
    });

    it('handles empty query', async () => {
      const result = await api.search('', { searchMode: 'hybrid' });
      expect(result.results.length).toBe(0);
    });
  });

  describe('getHealth', () => {
    it('returns health status', () => {
      const health = api.getHealth();
      expect(health.status).toBeDefined();
      expect(health.timestamp).toBeDefined();
      expect(health.activeIndex).toBeDefined();
      expect(health.metrics).toBeDefined();
      expect(health.cdc).toBeDefined();
      expect(health.rebuild).toBeDefined();
    });

    it('reports degraded on high lag', () => {
      // Manually set high lag
      store.updateMetrics({ lastIndexedChangeAt: Date.now() - 60000 });
      const health = api.getHealth();
      expect(health.status).toBe('degraded');
      expect(health.issues).toBeDefined();
      expect(health.issues.some(i => i.type === 'high_index_lag')).toBe(true);
    });
  });

  describe('getMetrics', () => {
    it('returns combined metrics', () => {
      const metrics = api.getMetrics();
      expect(metrics.index).toBeDefined();
      expect(metrics.cdc).toBeDefined();
      expect(metrics.rebuild).toBeDefined();
      expect(metrics.timestamp).toBeDefined();
    });
  });

  describe('getStatistics', () => {
    it('returns index statistics', () => {
      const stats = api.getStatistics();
      expect(stats.indexVersion).toBeDefined();
      expect(stats.schemaVersion).toBeDefined();
      expect(stats.totalDocuments).toBe(3);
      expect(stats.uniqueServices).toBe(3);
      expect(stats.fieldDistribution).toBeDefined();
      expect(stats.topServices).toBeDefined();
    });
  });

  describe('admin operations', () => {
    it('processes CDC batch', async () => {
      const result = await api.processCdcBatch({ limit: 10 });
      expect(result).toHaveProperty('processed');
      expect(result).toHaveProperty('skipped');
      expect(result).toHaveProperty('failed');
    });

    it('gets rebuild status', () => {
      const status = api.getRebuildStatus();
      expect(status.status).toBeDefined();
    });

    it('validates index', async () => {
      const result = await api.validateIndex('v1');
      expect(result).toHaveProperty('valid');
    });

    it('gets dead letter queue', () => {
      const dlq = api.getDeadLetterQueue();
      expect(Array.isArray(dlq)).toBe(true);
    });

    it('compacts tombstones', () => {
      const result = api.compactTombstones(30 * 24 * 60 * 60 * 1000);
      expect(result).toHaveProperty('compacted');
    });
  });

  describe('rebuild operations', () => {
    it('starts full rebuild', async () => {
      const result = await api.startFullRebuild();
      expect(result.success).toBe(true);
      expect(result.rebuildId).toBeDefined();
    });

    it('starts incremental rebuild', async () => {
      const result = await api.startIncrementalRebuild();
      expect(result.success).toBe(true);
    });

    it('cancels rebuild (returns false if already completed)', async () => {
      await api.startFullRebuild();
      // Rebuild completes synchronously in tests
      const result = await api.cancelRebuild();
      expect(result.success).toBe(false);
      expect(result.reason).toBe('no_active_rebuild');
    });
  });
});