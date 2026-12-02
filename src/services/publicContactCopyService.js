const PRIVATE_VISIBILITIES = new Set(['private', 'internal', 'hidden', 'staff-only']);

function isPublicEntry(entry) {
  if (!entry || typeof entry !== 'object') return true;
  if (entry.isPrivate === true || entry.hidden === true) return false;
  if (typeof entry.visibility === 'string' && PRIVATE_VISIBILITIES.has(entry.visibility.trim().toLowerCase())) {
    return false;
  }
  return true;
}

/**
 * Extracts only eligible public contact details (phone, email, official URL)
 * from a civic service record. Never exposes hidden or private contact fields.
 */
export function extractEligiblePublicContacts(service) {
  if (!service || typeof service !== 'object') return [];

  const contacts = [];
  const seen = new Set();

  const addContact = (type, label, rawValue) => {
    if (typeof rawValue !== 'string') return;
    const value = rawValue.trim();
    if (!value) return;
    const key = `${type}:${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    contacts.push({ id: `${type}-${contacts.length + 1}`, type, label, value });
  };

  if (typeof service.publicHelpline === 'string') {
    addContact('phone', 'Public Helpline', service.publicHelpline);
  }
  if (typeof service.helpline === 'string') {
    addContact('phone', 'Official Helpline', service.helpline);
  }
  if (typeof service.publicPhone === 'string') {
    addContact('phone', 'Office Phone', service.publicPhone);
  }

  if (typeof service.publicEmail === 'string') {
    addContact('email', 'Public Support Email', service.publicEmail);
  }
  if (typeof service.supportEmail === 'string') {
    addContact('email', 'Official Support Email', service.supportEmail);
  }

  if (typeof service.officialLink === 'string') {
    addContact('url', 'Official Portal URL', service.officialLink);
  }
  if (typeof service.portalUrl === 'string') {
    addContact('url', 'Service Portal URL', service.portalUrl);
  }

  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (!isPublicEntry(src)) continue;
      if (src && typeof src.url === 'string') {
        addContact('url', src.name || 'Official Source URL', src.url);
      }
      if (src && typeof src.phone === 'string') {
        addContact('phone', src.name ? `${src.name} Phone` : 'Official Phone', src.phone);
      }
      if (src && typeof src.email === 'string') {
        addContact('email', src.name ? `${src.name} Email` : 'Official Email', src.email);
      }
    }
  }

  if (Array.isArray(service.publicContacts)) {
    for (const item of service.publicContacts) {
      if (!isPublicEntry(item)) continue;
      if (item && ['phone', 'email', 'url'].includes(item.type)) {
        addContact(item.type, item.label || 'Public Contact', item.value);
      }
    }
  }

  return contacts;
}

/**
 * Copies only the selected public contact value to the clipboard, returning
 * a structured result with graceful fallback when clipboard access is denied.
 */
export async function copyPublicContactValue(value, clipboardApi = globalThis?.navigator?.clipboard) {
  const cleanValue = typeof value === 'string' ? value.trim() : '';
  if (!cleanValue) {
    return {
      ok: false,
      fallbackRequired: true,
      copiedValue: null,
      message: 'No contact value available to copy.'
    };
  }

  if (!clipboardApi || typeof clipboardApi.writeText !== 'function') {
    return {
      ok: false,
      fallbackRequired: true,
      copiedValue: null,
      message: 'Clipboard access is unavailable. Please select and copy the text manually.'
    };
  }

  try {
    await clipboardApi.writeText(cleanValue);
    return {
      ok: true,
      fallbackRequired: false,
      copiedValue: cleanValue,
      message: 'Copied to clipboard.'
    };
  } catch {
    return {
      ok: false,
      fallbackRequired: true,
      copiedValue: null,
      message: 'Clipboard permission was denied. Please select and copy the text manually.'
    };
  }
}
