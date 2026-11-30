import { describe, it, expect, beforeEach } from 'vitest';
import {
  ApplicationNotesWorkspaceService,
  NOTE_TAGS
} from './applicationNotesWorkspaceService';

describe('ApplicationNotesWorkspaceService', () => {
  let service;

  beforeEach(() => {
    service = new ApplicationNotesWorkspaceService();
  });

  it('creates and organizes application notes for an authenticated user', () => {
    const res = service.createNote('citizen_1', {
      serviceCode: 'IN-INCOME-CERT',
      title: 'Tehsildar verification inquiry',
      content: 'Need to submit land registry tax receipt copy at counter 4.',
      tag: NOTE_TAGS.OFFICER_REMARKS,
      pinned: true
    });

    expect(res.success).toBe(true);
    expect(res.note.id).toBeDefined();
    expect(res.note.pinned).toBe(true);
    expect(res.note.tag).toBe(NOTE_TAGS.OFFICER_REMARKS);
  });

  it('intercepts and rejects notes containing sensitive passwords, PINs or Aadhaar strings', () => {
    const res = service.createNote('citizen_1', {
      title: 'Secret details',
      content: 'My portal password: SuperSecret@123 and pin: 9988'
    });

    expect(res.success).toBe(false);
    expect(res.code).toBe('SENSITIVE_DATA_DETECTED');
  });

  it('prevents user from modifying or deleting notes owned by someone else', () => {
    const created = service.createNote('citizen_1', {
      title: 'Personal checklist',
      content: 'Collect physically signed copy from office.'
    });

    const updateAttempt = service.updateNote(created.note.id, 'citizen_2', {
      content: 'Tampered note.'
    });
    expect(updateAttempt.success).toBe(false);
    expect(updateAttempt.code).toBe('FORBIDDEN');

    const deleteAttempt = service.deleteNote(created.note.id, 'citizen_2');
    expect(deleteAttempt.success).toBe(false);
    expect(deleteAttempt.code).toBe('FORBIDDEN');
  });

  it('filters and sorts notes by pin status and service code', () => {
    service.createNote('citizen_1', {
      serviceCode: 'IN-VOTER',
      title: 'Unpinned note',
      content: 'Check polling station list.',
      pinned: false
    });

    service.createNote('citizen_1', {
      serviceCode: 'IN-VOTER',
      title: 'Pinned priority note',
      content: 'Form 6 application reference number noted.',
      pinned: true
    });

    const notes = service.getUserNotes('citizen_1', { serviceCode: 'IN-VOTER' });
    expect(notes.length).toBe(2);
    expect(notes[0].pinned).toBe(true);
    expect(notes[0].title).toBe('Pinned priority note');
  });
});
