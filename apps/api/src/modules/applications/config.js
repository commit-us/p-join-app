// Submission consent, separate from signup consent. No fallback text/version.
// Both values must be deployed together after the consent content is approved.
export function applicationConsentConfiguration(env = process.env) {
  const text = env.APPLICATION_PRIVACY_CONSENT_TEXT?.trim();
  const version = env.APPLICATION_PRIVACY_CONSENT_VERSION?.trim();
  return text && version ? Object.freeze({ text, version }) : undefined;
}
