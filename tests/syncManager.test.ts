import { describe, expect, it } from 'vitest';
import {
  hasRemoteChangedSinceLastSync,
  resolveSyncDecision,
} from '../src/sync/syncManager';

describe('syncManager conflict resolution', () => {
  it('detects remote revision or modifiedTime changes as conflict trigger', () => {
    expect(
      hasRemoteChangedSinceLastSync(
        { remoteHeadRevisionId: 'rev-1', remoteModifiedTime: 1000 },
        { headRevisionId: 'rev-2', modifiedTimeMs: 1000 }
      )
    ).toBe(true);

    expect(
      hasRemoteChangedSinceLastSync(
        { remoteHeadRevisionId: 'rev-1', remoteModifiedTime: 1000 },
        { headRevisionId: 'rev-1', modifiedTimeMs: 3000 }
      )
    ).toBe(true);

    expect(
      hasRemoteChangedSinceLastSync(
        { remoteHeadRevisionId: 'rev-1', remoteModifiedTime: 1000 },
        { headRevisionId: 'rev-1', modifiedTimeMs: 1200 }
      )
    ).toBe(false);
  });

  it('resolves upload, pull, purge, and delete decisions cleanly', () => {
    expect(
      resolveSyncDecision(
        {
          deletedAt: 5000,
          driveFileId: 'drive-1',
          updatedAt: 4000,
          syncStatus: 'pending',
        },
        undefined
      )
    ).toBe('delete-remote');

    expect(
      resolveSyncDecision(
        {
          deletedAt: undefined,
          driveFileId: 'drive-1',
          updatedAt: 2000,
          syncStatus: 'synced',
        },
        undefined
      )
    ).toBe('purge-local');

    expect(
      resolveSyncDecision(
        {
          deletedAt: undefined,
          driveFileId: 'drive-1',
          updatedAt: 5000,
          syncStatus: 'pending',
        },
        { id: 'drive-1', modifiedTimeMs: 3000, headRevisionId: 'r1' }
      )
    ).toBe('upload-local');

    expect(
      resolveSyncDecision(
        {
          deletedAt: undefined,
          driveFileId: 'drive-1',
          updatedAt: 2000,
          syncStatus: 'synced',
        },
        { id: 'drive-1', modifiedTimeMs: 5000, headRevisionId: 'r2' }
      )
    ).toBe('pull-remote');
  });
});
