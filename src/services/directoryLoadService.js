/**
 * Loading the service directory for the /services page (#1965, building on #1945).
 *
 * The page never shows the text of an exception: a JavaScript error message means nothing to a
 * resident and can carry details from saved data. The page shows the plain wording of
 * DirectoryStatePanel instead, and the error goes to logDiagnostic, which keeps only safe fields.
 */
import { getAllServices } from './serviceCatalog';
import { logDiagnostic } from '../utils/diagnostics';

/**
 * Reads the directory once. Never throws.
 * @returns {{ services: object[], status: 'ready' | 'error' }}
 */
export const loadDirectoryServices = () => {
  try {
    const items = getAllServices();
    return { services: Array.isArray(items) ? items : [], status: 'ready' };
  } catch (err) {
    logDiagnostic('Service directory failed to load', err);
    return { services: [], status: 'error' };
  }
};

/**
 * What the live region says after a retry. Every failed attempt gets different words (its number),
 * so a screen reader announces the second and third failure too instead of staying silent.
 */
export const retryAnnouncement = (result, failedRetries = 0) => {
  if (result.status === 'ready') {
    const count = result.services.length;
    return `Loaded ${count} civic ${count === 1 ? 'service' : 'services'}.`;
  }
  return `The directory still could not be loaded (retry ${failedRetries}). You can try again, or use the official portal of your state.`;
};
