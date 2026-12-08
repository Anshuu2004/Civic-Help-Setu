/**
 * Reusable Application Notes Workspace Service
 * Issue #1551: Add a reusable application notes workspace
 *
 * Provides a client-side and authenticated citizen scratchpad workspace
 * for drafting application questions, jotting officer remarks, and tracking
 * steps across civic services with strict PII filtering and tag organization.
 */

export const NOTE_TAGS = {
  PREPARATION: 'PREPARATION',
  OFFICER_REMARKS: 'OFFICER_REMARKS',
  FEE_RECEIPT: 'FEE_RECEIPT',
  DISPATCH_QUERY: 'DISPATCH_QUERY',
  GENERAL: 'GENERAL'
};

const PII_DETECT_PATTERNS = [
  /\b\d{4}\s?\d{4}\s?\d{4}\b/, // Aadhaar pattern
  /\b[A-Z]{5}[0-9]{4}[A-Z]{1}\b/i, // PAN pattern
  /\b(password|secret|pin|otp)[\s:=]+[\w!@#$%^&*]+\b/i
];

export class ApplicationNotesWorkspaceService {
  constructor() {
    this.notesStore = new Map(); // noteId -> NoteRecord
  }

  /**
   * Scans text content for forbidden sensitive identifiers
   */
  validateNoteContent(content) {
    if (!content || typeof content !== 'string') {
      return { valid: false, reason: 'EMPTY_CONTENT' };
    }
    for (const pattern of PII_DETECT_PATTERNS) {
      if (pattern.test(content)) {
        return {
          valid: false,
          reason: 'SENSITIVE_DATA_DETECTED',
          message: 'Notes cannot contain plain passwords, PINs, OTPs, or national identity numbers (Aadhaar/PAN).'
        };
      }
    }
    return { valid: true };
  }

  /**
   * Creates a new application note
   */
  createNote(userId, payload) {
    if (!userId) {
      return { success: false, code: 'UNAUTHORIZED', message: 'User identification required.' };
    }

    const title = (payload.title || '').trim();
    if (!title) {
      return { success: false, code: 'TITLE_REQUIRED', message: 'Note title is required.' };
    }

    const content = (payload.content || '').trim();
    const validation = this.validateNoteContent(content);
    if (!validation.valid) {
      return { success: false, code: validation.reason, message: validation.message };
    }

    const noteId = `note_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const noteRecord = {
      id: noteId,
      userId,
      serviceCode: payload.serviceCode ? String(payload.serviceCode).trim().toUpperCase() : null,
      title,
      content,
      tag: Object.values(NOTE_TAGS).includes(payload.tag) ? payload.tag : NOTE_TAGS.GENERAL,
      pinned: Boolean(payload.pinned),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.notesStore.set(noteId, noteRecord);

    return { success: true, note: noteRecord };
  }

  /**
   * Updates an existing note
   */
  updateNote(noteId, userId, updates) {
    const note = this.notesStore.get(noteId);
    if (!note) {
      return { success: false, code: 'NOT_FOUND', message: 'Note not found.' };
    }
    if (note.userId !== userId) {
      return { success: false, code: 'FORBIDDEN', message: 'Cannot modify notes owned by other users.' };
    }

    if (updates.content !== undefined) {
      const validation = this.validateNoteContent(updates.content);
      if (!validation.valid) {
        return { success: false, code: validation.reason, message: validation.message };
      }
      note.content = updates.content.trim();
    }

    if (updates.title !== undefined) {
      note.title = updates.title.trim();
    }

    if (updates.tag !== undefined && Object.values(NOTE_TAGS).includes(updates.tag)) {
      note.tag = updates.tag;
    }

    if (updates.pinned !== undefined) {
      note.pinned = Boolean(updates.pinned);
    }

    note.updatedAt = new Date().toISOString();
    return { success: true, note };
  }

  deleteNote(noteId, userId) {
    const note = this.notesStore.get(noteId);
    if (!note) {
      return { success: false, code: 'NOT_FOUND', message: 'Note not found.' };
    }
    if (note.userId !== userId) {
      return { success: false, code: 'FORBIDDEN', message: 'Unauthorized note deletion.' };
    }

    this.notesStore.delete(noteId);
    return { success: true, message: 'Note deleted successfully.' };
  }

  getUserNotes(userId, filter = {}) {
    let list = Array.from(this.notesStore.values()).filter(n => n.userId === userId);

    if (filter.serviceCode) {
      const code = String(filter.serviceCode).trim().toUpperCase();
      list = list.filter(n => n.serviceCode === code);
    }

    if (filter.tag) {
      list = list.filter(n => n.tag === filter.tag);
    }

    // Sort pinned notes first, then by updated timestamp desc
    return list.sort((a, b) => {
      if (a.pinned === b.pinned) {
        return new Date(b.updatedAt) - new Date(a.updatedAt);
      }
      return a.pinned ? -1 : 1;
    });
  }
}

export default ApplicationNotesWorkspaceService;
