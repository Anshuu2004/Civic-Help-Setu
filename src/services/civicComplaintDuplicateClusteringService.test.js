import { describe, it, expect } from 'vitest';
import { clusterDuplicateComplaints } from './civicComplaintDuplicateClusteringService';

describe('Civic Complaint Duplicate Clustering (#1881)', () => {
  it('clusters complaints by ward and category and flags human review', () => {
    const clusters = clusterDuplicateComplaints([
      { id: 'c1', wardCode: 'W1', category: 'Water' },
      { id: 'c2', wardCode: 'W1', category: 'Water' },
      { id: 'c3', wardCode: 'W2', category: 'Roads' },
    ]);
    expect(clusters.length).toBe(2);
    expect(clusters[0].requiresHumanReview).toBe(true);
    expect(clusters[0].merged).toBe(false);
    expect(clusters[1].requiresHumanReview).toBe(false);
  });
});
