/**
 * Shared utilities for config generation and validation
 */

/**
 * Generate environment variable matrix for documentation.
 * generateDocContent calls it, and generate-docs.mjs and validate.mjs both
 * call generateDocContent, so the generator and the validator stay in sync.
 */
export function generateEnvironmentMatrix(ConfigRegistry) {
  const envs = Object.keys(ConfigRegistry.environments);
  const allVars = new Set();

  envs.forEach(env => {
    Object.keys(ConfigRegistry.environments[env]).forEach(v => allVars.add(v));
  });

  const rows = Array.from(allVars).map(varName => {
    const cells = envs.map(env => {
      const config = ConfigRegistry.environments[env][varName];
      if (!config) return '-';
      // Handle null values explicitly
      if (config.value === null) return '(omitted)';
      // A fallback value comes from the code's fallback logic, not from an env var
      if (config.source === 'fallback') return `(fallback: \`${config.value}\`)`;
      const required = config.required ? ' ✓' : '';
      return `\`${config.value}\`${required}`;
    });
    return `| \`${varName}\` | ${cells.join(' | ')} |`;
  });

  const headerRow = `| Variable | ${envs.join(' | ')} |`;
  // Fixed-width separator: 10 dashes per column regardless of variable name length.
  // GitHub Markdown renders tables correctly with short separators — cosmetic only.
  const separatorRow = `|----------|${envs.map(() => '----------').join('|')}|`;

  return `${headerRow}\n${separatorRow}\n${rows.join('\n')}`;
}

/**
 * Generate build flags matrix for documentation.
 */
export function generateBuildFlagsMatrix(ConfigRegistry) {
  const envs = Object.keys(ConfigRegistry.environments);
  const flags = ConfigRegistry.buildFlags;

  const rows = Object.entries(flags).map(([flagName, values]) => {
    const cells = envs.map(env => {
      const v = values[env];
      return v === undefined ? '-' : `\`${v}\``;
    });
    return `| \`${flagName}\` | ${cells.join(' | ')} |`;
  });

  const headerRow = `| Flag | ${envs.join(' | ')} |`;
  const separatorRow = `|------|${envs.map(() => '----------').join('|')}|`;

  return `${headerRow}\n${separatorRow}\n${rows.join('\n')}`;
}

/**
 * Generate the full documentation content from the registry.
 * generate-docs.mjs calls it to write the file, and validate.mjs calls it to
 * compare against the file on disk. Because both use this function, validation
 * catches every format change.
 */
export function generateDocContent(ConfigRegistry) {
  return `# Environment Configuration Reference

> **⚠️** \`npm run config:generate\` writes this file from \`config/registry.mjs\`. Don't edit it by hand.

## Environment Variable Matrix

${generateEnvironmentMatrix(ConfigRegistry)}

✓ = Required | (fallback: ...) = the value the code's fallback logic supplies when no env var sets one

## Build Flags

Astro sets these build flags itself; workflow env vars can't change them:

${generateBuildFlagsMatrix(ConfigRegistry)}

## Astro Configuration

### base: \`${ConfigRegistry.astro.base.value}\`
- Location: ${ConfigRegistry.astro.base.location}
- Reason: ${ConfigRegistry.astro.base.reason}
- Impacts: ${ConfigRegistry.astro.base.impact.join(', ')}

### trailingSlash: \`${ConfigRegistry.astro.trailingSlash.value}\`
- Location: ${ConfigRegistry.astro.trailingSlash.location}
- Reason: ${ConfigRegistry.astro.trailingSlash.reason}
- Impacts:
${ConfigRegistry.astro.trailingSlash.impact.map(i => `  - ${i}`).join('\n')}

## Analytics Gating

### Cloudflare
- Gating: \`${ConfigRegistry.analytics.cloudflare.gating}\`
- Location: ${ConfigRegistry.analytics.cloudflare.location}
- Test policy: ${ConfigRegistry.analytics.cloudflare.testPolicy}

**Key:** \`import.meta.env.PROD\` gates analytics, not the hostname.

## Google Site Verification
- Gating: \`${ConfigRegistry.analytics.googleSiteVerification.gating}\`
- Location: ${ConfigRegistry.analytics.googleSiteVerification.location}
- Test policy: ${ConfigRegistry.analytics.googleSiteVerification.testPolicy ?? 'No separate test'}

## Deployment Infrastructure

### Production (AWS S3 + CloudFront)
- Platform: ${ConfigRegistry.deployment['production-deploy'].platform}
- Mechanism: ${ConfigRegistry.deployment['production-deploy'].mechanism}
- Variables (GitHub repository vars):
${Object.entries(ConfigRegistry.deployment['production-deploy'].variables)
  .map(([name, config]) => `  - \`${name}\`: ${config.source} (${config.location} reads it)`)
  .join('\n')}

`;
}
