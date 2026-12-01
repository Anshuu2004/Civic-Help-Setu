/**
 * Jurisdiction Boundary Ambiguity Resolver (#1874)
 *
 * Resolves overlapping or ambiguous municipal/state/central civic
 * service jurisdictions by returning ranked candidate authorities.
 */

export function resolveJurisdictionAmbiguity(pinCode, candidates = []) {
  const matches = candidates.filter(
    (c) => Array.isArray(c.pinPrefixes) && c.pinPrefixes.some((p) => String(pinCode).startsWith(p))
  );
  return {
    pinCode: String(pinCode || ''),
    ambiguous: matches.length > 1,
    candidateAuthorities: matches.map((m) => m.authorityName),
  };
}
