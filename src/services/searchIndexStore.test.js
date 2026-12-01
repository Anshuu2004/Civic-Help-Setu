/**
 * src/services/searchIndexStore.test.js
 *
 * Tests for the Search Index Store
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createInMemorySearchIndexStore } from './searchIndexStore.js';
import { generateDenseEmbedding } from './hybridRetrievalService.js';

describe('searchIndexStore', () => {
  let store;

  beforeEach(() => {
    store = createInMemorySearchIndexStore();
  });

  describe('index management', () => {
    it('creates an active index by default', () => {
      const active = store.getActiveIndex();
      expect(active).toBeDefined();
      expect(active.status).toBe('active');
      expect(active.schemaVersion).toBe(2);
    });

    it('creates new index versions', () => {
      const newIndex = store.createIndexVersion('v2', 2);
      expect(newIndex.versionId).toBe('v2');
      expect(newIndex.schemaVersion).toBe(2);
      expect(newIndex.status).toBe('building');
    });

    it('throws on duplicate version', () => {
      store.createIndexVersion('v2');
      expect(() => store.createIndexVersion('v2')).toThrow('already exists');
    });

    it('activates index version (blue-green swap)', () => {
      store.createIndexVersion('v2');
      const activated = store.activateIndex('v2');
      expect(activated.status).toBe('active');

      const oldActive = store.getIndex('v1');
      expect(oldActive.status).toBe('standby');
    });

    it('deprecates index version', () => {
      store.createIndexVersion('v2');
      store.activateIndex('v2');
      store.deprecateIndex('v1');
      expect(store.getIndex('v1').status).toBe('deprecated');
    });

    it('deletes non-active index version', () => {
      store.createIndexVersion('v2');
      const deleted = store.deleteIndexVersion('v2');
      expect(deleted).toBe(true);
      expect(store.getIndex('v2')).toBeNull();
    });

    it('throws when deleting active index', () => {
      expect(() => store.deleteIndexVersion('v1')).toThrow('Cannot delete active index');
    });

    it('gets all indexes', () => {
      store.createIndexVersion('v2');
      store.activateIndex('v2');
      const all = store.getAllIndexes();
      expect(all.length).toBe(2);
      expect(all.find(i => i.versionId === 'v1').status).toBe('standby');
      expect(all.find(i => i.versionId === 'v2').status).toBe('active');
    });
  });

  describe('document operations', () => {
    it('upserts a document', () => {
      const result = store.upsertDocument('doc1', 'test content', { field: 'test' });
      expect(result.deduplicated).toBe(false);
      expect(result.docId).toBe('doc1');
      expect(result.contentHash).toBeDefined();
    });

    it('gets a document', () => {
      store.upsertDocument('doc1', 'test content', { field: 'test' });
      const doc = store.getDocument('doc1');
      expect(doc).toBeDefined();
      expect(doc.content).toBe('test content');
      expect(doc.metadata.field).toBe('test');
      expect(doc.vector).toBeInstanceOf(Float32Array);
    });

    it('checks document existence', () => {
      store.upsertDocument('doc1', 'test content');
      expect(store.hasDocument('doc1')).toBe(true);
      expect(store.hasDocument('nonexistent')).toBe(false);
    });

    it('deduplicates by content hash', () => {
      const content = 'same content';
      store.upsertDocument('doc1', content);
      const result = store.upsertDocument('doc2', content);
      expect(result.deduplicated).toBe(true);
      expect(result.existingDocId).toBe('doc1');
    });

    it('allows force upsert to override deduplication', () => {
      const content = 'same content';
      store.upsertDocument('doc1', content);
      const result = store.upsertDocument('doc2', content, {}, { force: true });
      expect(result.deduplicated).toBe(false);
    });

    it('deletes a document and adds tombstone', () => {
      store.upsertDocument('doc1', 'test content');
      const result = store.deleteDocument('doc1', 'user_deleted');
      expect(result.deleted).toBe(true);
      expect(store.hasDocument('doc1')).toBe(false);
      expect(store.hasTombstone('doc1')).toBe(true);
    });

    it('handles delete of non-existent document', () => {
      const result = store.deleteDocument('nonexistent');
      expect(result.deleted).toBe(false);
      expect(result.wasTombstone).toBe(true);
      expect(store.hasTombstone('nonexistent')).toBe(true);
    });
  });

  describe('tombstone operations', () => {
    it('adds tombstone', () => {
      store.addTombstone('doc1', 'deleted');
      expect(store.hasTombstone('doc1')).toBe(true);
      const tombstones = store.getTombstones();
      expect(tombstones.length).toBe(1);
      expect(tombstones[0].docId).toBe('doc1');
      expect(tombstones[0].reason).toBe('deleted');
    });

    it('compacts old tombstones', () => {
      const oldTime = Date.now() - 31 * 24 * 60 * 60 * 1000; // 31 days ago
      store.addTombstone('doc1', 'deleted');
      // Manually set old timestamp
      const index = store.getActiveIndex();
      index.tombstones.get('doc1').deletedAt = oldTime;

      const compacted = store.compactTombstones(30 * 24 * 60 * 60 * 1000); // 30 days TTL
      expect(compacted).toBe(1);
      expect(store.hasTombstone('doc1')).toBe(false);
    });

    it('does not compact recent tombstones', () => {
      store.addTombstone('doc1', 'deleted');
      const compacted = store.compactTombstones(30 * 24 * 60 * 60 * 1000);
      expect(compacted).toBe(0);
      expect(store.hasTombstone('doc1')).toBe(true);
    });
  });

  describe('bulk operations', () => {
    it('bulk upserts documents', () => {
      const docs = [
        { docId: 'doc1', content: 'content 1', metadata: { field: 'a' } },
        { docId: 'doc2', content: 'content 2', metadata: { field: 'b' } },
      ];
      const results = store.bulkUpsert(docs);
      expect(results.length).toBe(2);
      expect(results.every(r => r.success)).toBe(true);
      expect(store.hasDocument('doc1')).toBe(true);
      expect(store.hasDocument('doc2')).toBe(true);
    });

    it('bulk deletes documents', () => {
      store.upsertDocument('doc1', 'content 1');
      store.upsertDocument('doc2', 'content 2');
      const results = store.bulkDelete(['doc1', 'doc2']);
      expect(results.length).toBe(2);
      expect(results.every(r => r.success)).toBe(true);
      expect(store.hasDocument('doc1')).toBe(false);
      expect(store.hasDocument('doc2')).toBe(false);
      expect(store.hasTombstone('doc1')).toBe(true);
      expect(store.hasTombstone('doc2')).toBe(true);
    });
  });

  describe('search operations', () => {
    beforeEach(() => {
      store.upsertDocument('doc1', 'income certificate eligibility requirements', { field: 'eligibility', serviceId: 'income-cert' });
      store.upsertDocument('doc2', 'caste certificate application process', { field: 'process', serviceId: 'caste-cert' });
      store.upsertDocument('doc3', 'ration card documents needed', { field: 'documents', serviceId: 'ration-card' });
    });

    it('performs lexical search', () => {
      const result = store.search('certificate');
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results[0].score).toBeGreaterThan(0);
    });

    it('performs vector search', () => {
      const queryVector = generateDenseEmbedding('certificate');
      const result = store.searchVector(queryVector);
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results[0].similarity).toBeGreaterThan(0);
    });

    it('returns empty results for no match', () => {
      const result = store.search('xyz nonexistent query');
      expect(result.results.length).toBe(0);
    });
  });

  describe('checkpoint operations', () => {
    it('saves and retrieves checkpoint', () => {
      store.saveCheckpoint('op1', { lastEventId: 'evt-123', processed: 10 });
      const checkpoint = store.getCheckpoint('op1');
      expect(checkpoint).toBeDefined();
      expect(checkpoint.lastEventId).toBe('evt-123');
      expect(checkpoint.processed).toBe(10);
      expect(checkpoint.savedAt).toBeDefined();
    });

    it('deletes checkpoint', () => {
      store.saveCheckpoint('op1', { lastEventId: 'evt-123' });
      expect(store.getCheckpoint('op1')).toBeDefined();
      store.deleteCheckpoint('op1');
      expect(store.getCheckpoint('op1')).toBeNull();
    });
  });

  describe('metrics', () => {
    it('tracks metrics', () => {
      store.upsertDocument('doc1', 'content');
      const metrics = store.getMetrics();
      expect(metrics.totalDocuments).toBe(1);
      expect(metrics.lastIndexedChangeAt).toBeDefined();
    });

    it('updates metrics', () => {
      store.updateMetrics({ customMetric: 42 });
      const metrics = store.getMetrics();
      expect(metrics.customMetric).toBe(42);
    });
  });

  describe('schema migration', () => {
    it('migrates schema version', () => {
      // Create a v1 index first
      store.createIndexVersion('v1-test', 1);
      store.activateIndex('v1-test');
      store.upsertDocument('doc1', 'content', { oldField: 'value' });

      const result = store.migrateSchema(2, (doc) => ({
        metadata: { ...doc.metadata, newField: 'migrated', oldField: undefined },
      }));

      expect(result.migrated).toBe(true);
      expect(result.toVersion).toBe(2);

      const doc = store.getDocument('doc1');
      expect(doc.metadata.newField).toBe('migrated');
      expect(doc.metadata.oldField).toBeUndefined();
    });

    it('skips migration if already at target version', () => {
      const result = store.migrateSchema(2, () => ({}));
      expect(result.migrated).toBe(false);
      expect(result.reason).toBe('already_at_target_version');
    });

    it('throws for unsupported version', () => {
      expect(() => store.migrateSchema(99, () => ({}))).toThrow('Unsupported schema version');
    });
  });
});