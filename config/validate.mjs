#!/usr/bin/env node
/**
 * Validate configuration registry against actual code
 */

import { ConfigRegistry } from './registry.mjs';
import { generateDocContent } from './shared.mjs';
import { readFileSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { parse as parseYaml } from 'yaml';

const issues = [];

// Expected default for BUILD_ENV — the registry's local-develop environment supplies it.
// local-develop has no workflow, so its BUILD_ENV value is the schema default.
// Optional chaining + hardcoded fallback: if someone deletes or renames the registry path,
// the module still loads and validation reports a mismatch rather than crashing.
const BUILD_ENV_DEFAULT = ConfigRegistry.environments?.['local-develop']?.BUILD_ENV?.value ?? 'production';

// Read astro.config.ts once at top (several validations use it)
const astroConfigContent = existsSync('astro.config.ts')
  ? readFileSync('astro.config.ts', 'utf-8')
  : null;

// Extract env schema variable names once (several validations use them)
// Look for pattern "varName: envField" in astro.config.ts
const envSchemaVars = new Set();
if (astroConfigContent) {
  const varNameRegex = /(\w+):\s*envField/g;
  let match;

  while ((match = varNameRegex.exec(astroConfigContent)) !== null) {
    envSchemaVars.add(match[1]);
  }
}

// Validate astro.config.ts
if (astroConfigContent) {
  const astroConfig = astroConfigContent;

  const baseMatch = astroConfig.match(/const base = ["']([^"']+)["']/);
  if (baseMatch === null) {
    issues.push('Failed to extract base from astro.config.ts - config format may have changed');
  } else if (baseMatch[1] !== ConfigRegistry.astro.base.value) {
    issues.push(`base mismatch: registry says "${ConfigRegistry.astro.base.value}", code has "${baseMatch[1]}"`);
  }

  const trailingSlashMatch = astroConfig.match(/trailingSlash:\s*["'](\w+)["']/);
  if (trailingSlashMatch === null) {
    issues.push('Failed to extract trailingSlash from astro.config.ts - config format may have changed');
  } else if (trailingSlashMatch[1] !== ConfigRegistry.astro.trailingSlash.value) {
    issues.push(`trailingSlash mismatch: registry says "${ConfigRegistry.astro.trailingSlash.value}", code has "${trailingSlashMatch[1]}"`);
  }
}

/**
 * Strip comments from content to avoid false-positive substring matches.
 * Uses negative lookbehind to avoid matching :// in URLs (https://, http://).
 */
function stripComments(content) {
  return content
    .replace(/\/\*.*?\*\//gs, '')  // Strip multi-line block comments first (dotAll flag for newlines)
    .split('\n')
    .map(line => line.replace(/(?<!:)\/\/.*$/, ''))  // Then strip single-line comments
    .join('\n');
}

/**
 * Normalize whitespace for semantic comparison.
 * Collapses all whitespace sequences (including line breaks) to a single space
 * so harmless formatting changes (extra spaces, line breaks) don't fail validation.
 */
function normalizeWhitespace(str) {
  return str.replace(/\s+/g, ' ').trim();
}

// Validate analytics gating: each registry entry names the file that holds its
// gating expression.
for (const [name, { gating, location }] of Object.entries(ConfigRegistry.analytics)) {
  if (!location || !existsSync(location)) {
    issues.push(`${name} gating file "${location}" not found - update ConfigRegistry.analytics.${name}.location`);
    continue;
  }
  const contentWithoutComments = stripComments(readFileSync(location, 'utf-8'));
  if (!normalizeWhitespace(contentWithoutComments).includes(normalizeWhitespace(gating))) {
    issues.push(`${name} gating mismatch: expected "${gating}" in ${location}`);
  }
}

// Comprehensive workflow validation
// WORKFLOW_TO_ENV_MAP includes only workflows that run 'npm run build:ci'.
// Validation skips the others (linkwatch.yml, secrets-check.yml, etc.),
// because they don't run build:ci.
const WORKFLOW_TO_ENV_MAP = {
  'production-deploy.yml': 'production-deploy',
  'pr-visual-check.yml': 'pr-visual-check',
  'unit-tests.yml': 'unit-tests'
};

// Extracts env vars from the step that runs 'npm run build:ci'.
// This is more robust than matching step names, which can change during refactoring.
// If the build command changes, this function returns { found: false } with diagnostics.
function extractEnvVars(workflowContent) {
  const workflow = parseYaml(workflowContent);

  for (const job of Object.values(workflow.jobs || {})) {
    for (const step of (job.steps || [])) {
      if (step.run && step.run.includes('npm run build:ci') && step.env) {
        const envVars = {};
        for (const [key, value] of Object.entries(step.env)) {
          const raw = String(value);
          const secretMatch = raw.match(/\$\{\{\s*secrets\.(\w+)\s*\}\}/);
          const varMatch = raw.match(/\$\{\{\s*vars\.(\w+)\s*\}\}/);
          if (secretMatch) {
            envVars[key] = { refType: 'secret', refName: secretMatch[1] };
          } else if (varMatch) {
            envVars[key] = { refType: 'var', refName: varMatch[1] };
          } else {
            envVars[key] = raw;
          }
        }
        return { found: true, envVars };
      }
    }
  }

  // No step matched — collect step names and run commands for diagnostics
  const stepInfo = [];
  for (const job of Object.values(workflow.jobs || {})) {
    for (const step of (job.steps || [])) {
      const info = [];
      if (step.name) info.push(`name: "${step.name}"`);
      if (step.run) {
        const firstLine = step.run.split('\n')[0];
        const suffix = step.run.includes('\n') ? '...' : '';
        info.push(`run: "${firstLine}${suffix}"`);
      }
      if (info.length > 0) stepInfo.push(info.join(', '));
    }
  }
  return { found: false, stepInfo };
}

// Scan all workflow files
const workflowDir = '.github/workflows';
if (existsSync(workflowDir)) {
  const workflowFiles = readdirSync(workflowDir).filter(f => f.endsWith('.yml'));

  for (const workflowFile of workflowFiles) {
    const envName = WORKFLOW_TO_ENV_MAP[workflowFile];
    if (!envName) {
      console.log(`ℹ️  Skipping unmapped workflow: ${workflowFile} (not in WORKFLOW_TO_ENV_MAP)`);
      continue;
    }

    const workflowPath = join(workflowDir, workflowFile);
    const workflowContent = readFileSync(workflowPath, 'utf-8');
    const { found, envVars: actualEnvVars, stepInfo } = extractEnvVars(workflowContent);
    if (!found) {
      issues.push(`${workflowFile}: no step runs 'npm run build:ci'. Available steps: ${stepInfo.join('; ')}`);
      continue;
    }

    const registryEnv = ConfigRegistry.environments[envName];
    if (!registryEnv) {
      issues.push(`Workflow ${workflowFile} maps to environment "${envName}" but registry has no such environment`);
      continue;
    }

    // Check: workflow vars present in registry
    for (const [varName, actualValue] of Object.entries(actualEnvVars)) {
      const registryVar = registryEnv[varName];
      if (!registryVar) {
        issues.push(`${workflowFile} sets ${varName} but registry environment "${envName}" omits it`);
        continue;
      }

      // Validate value consistency: registry and workflow must match
      if (typeof actualValue === 'object') {
        // Secret or var reference — validate source type alignment to catch miswiring
        // (e.g., using vars.* where the registry expects secrets.*, or referencing the wrong namespace)
        const expectedRefType = registryVar.source === 'secret' ? 'secret'
          : registryVar.source === 'github-var' ? 'var'
          : null;
        const refDisplay = actualValue.refType === 'secret'
          ? `secrets.${actualValue.refName}`
          : `vars.${actualValue.refName}`;
        if (expectedRefType && actualValue.refType !== expectedRefType) {
          issues.push(`${workflowFile} ${varName}: registry source is '${registryVar.source}' but workflow uses ${refDisplay}`);
        } else if (registryVar.value !== 'required') {
          issues.push(`${workflowFile} ${varName}: registry has literal value "${registryVar.value}" but workflow uses ${refDisplay}`);
        }
      } else {
        if (actualValue !== registryVar.value) {
          issues.push(`${workflowFile} ${varName} mismatch: registry="${registryVar.value}", workflow="${actualValue}"`);
        }
      }
    }

    // Check: registry vars present in workflow (except optional vars).
    // import.meta.env.PROD is in buildFlags (not environments), so it needs no special case.
    for (const varName of Object.keys(registryEnv)) {
      const registryVar = registryEnv[varName];
      if (registryVar.required === false) continue; // Optional vars may not be in workflow
      if (!Object.hasOwn(actualEnvVars, varName)) {
        issues.push(`Registry environment "${envName}" documents ${varName} but ${workflowFile} doesn't set it`);
      }
    }

    // Validate deployment variables (GitHub vars.*)
    if (ConfigRegistry.deployment && ConfigRegistry.deployment[envName]) {
      const deploymentConfig = ConfigRegistry.deployment[envName];
      const registryDeployVars = deploymentConfig.variables || {};

      // Extract GitHub variables from workflow content (vars.VARIABLE_NAME)
      const githubVarRegex = /vars\.(\w+)/g;
      const actualDeployVars = new Set();
      let deployMatch;

      while ((deployMatch = githubVarRegex.exec(workflowContent)) !== null) {
        actualDeployVars.add(deployMatch[1]);
      }

      // Check: workflow deployment vars present in registry
      for (const varName of actualDeployVars) {
        if (!registryDeployVars[varName]) {
          issues.push(`${workflowFile} uses vars.${varName} but registry deployment "${envName}" doesn't document it`);
        }
      }

      // Check: registry deployment vars present in workflow
      for (const varName of Object.keys(registryDeployVars)) {
        if (!actualDeployVars.has(varName)) {
          issues.push(`Registry deployment "${envName}" documents ${varName} but ${workflowFile} doesn't use it`);
        }
      }
    }
  }
}

// Verify all WORKFLOW_TO_ENV_MAP entries exist on disk.
// If someone renames a workflow, its map entry silently stops matching —
// validation skips the environment, and nothing catches the drift.
if (existsSync(workflowDir)) {
  for (const workflowFile of Object.keys(WORKFLOW_TO_ENV_MAP)) {
    if (!existsSync(join(workflowDir, workflowFile))) {
      issues.push(`WORKFLOW_TO_ENV_MAP references "${workflowFile}" but it doesn't exist in ${workflowDir} — update or remove the map entry`);
    }
  }
}

// Validate astro.config.ts env schema coverage
// Check that at least one registry environment documents each env schema var
for (const varName of envSchemaVars) {
  let foundInRegistry = false;

  for (const envName of Object.keys(ConfigRegistry.environments)) {
    if (ConfigRegistry.environments[envName][varName]) {
      foundInRegistry = true;
      break;
    }
  }

  if (!foundInRegistry) {
    issues.push(`astro.config.ts env schema declares ${varName} but no registry environment documents it`);
  }
}

/**
 * Recursively find files matching extensions
 */
function findFiles(dir, extensions, results = []) {
  if (!existsSync(dir)) return results;

  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip node_modules, dist, etc.
      if (!['node_modules', 'dist', '.git', 'coverage'].includes(entry.name)) {
        findFiles(fullPath, extensions, results);
      }
    } else if (entry.isFile()) {
      const ext = entry.name.split('.').pop();
      if (extensions.includes(ext)) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

// Validate process.env usage against env schema
// Build-time env vars that MUST be in env schema (envSchemaVars)
// (src/ code that runs during the Astro build uses them)

// Env vars allowed outside astro.config.ts env schema.
// Add here when: (1) only scripts/ or tests/ use it, (2) it's a well-known platform var
// (NODE_ENV, CI, DISPLAY), or (3) it's a dev-tool toggle irrelevant to Astro builds.
// Do NOT add Astro build vars here — declare those in astro.config.ts env schema instead.
const testEnvVars = new Set([
  'NODE_ENV',
  'DISABLE_DEV_TOOLBAR',           // Astro dev toolbar toggle
  'PLAYWRIGHT_IGNORE_HTTPS_ERRORS', // scripts/check-links.js
  'PLAYWRIGHT_HEADED',              // scripts/lib/browser-mode.js
  'PLAYWRIGHT_TEST_BASE_URL',       // tests/ (analytics test gating)
  'CI',                             // CI detection (scripts/lib/browser-mode.js)
  'DISPLAY',                        // X11 display (scripts/lib/browser-mode.js)
  'WAYLAND_DISPLAY',                // Wayland display (scripts/lib/browser-mode.js)
  'ARCHIVE_PREVIEW_PORT',           // scripts/build-archive-pdf.mjs (preview port override)
  'RESUME_PREVIEW_PORT',            // print-resume-pdf.mjs + build-resume-variant.mjs (port override)
  'RESUME_VARIANTS_DIR',            // scripts/build-resume-variant.mjs (variants dir override)
  'NOTION_API_TOKEN',               // scripts/migrate-notion-post.mjs, scripts/notion-writeback.mjs
  'NOTION_BLOG_BACKLOG_DATA_SOURCE_ID', // scripts/migrate-notion-post.mjs
  'GH_TOKEN',                       // scripts/migrate-notion-post.mjs (gh CLI open-PR guard)
  'GITHUB_OUTPUT',                  // well-known GitHub Actions platform var (scripts/migrate-notion-post.mjs)
]);

// Scan all TypeScript/JavaScript files in src/ and scripts/
const srcFiles = findFiles('src', ['ts', 'astro', 'js', 'mjs']);
const scriptFiles = findFiles('scripts', ['js', 'mjs']);
const allFiles = [...srcFiles, ...scriptFiles];

for (const filePath of allFiles) {
  const content = readFileSync(filePath, 'utf-8');
  const processEnvRegex = /process\.env\.(\w+)/g;
  let match;

  while ((match = processEnvRegex.exec(content)) !== null) {
    const varName = match[1];

    // Files in src/ must use only env schema vars — src/ production code may not use
    // testEnvVars (dev-tool/test-only). Declare build-time vars in astro.config.ts.
    if (filePath.startsWith('src/')) {
      if (!envSchemaVars.has(varName)) {
        issues.push(`${filePath} uses process.env.${varName} but astro.config.ts env schema doesn't declare it (src/ may not use testEnvVars)`);
      }
    }
    // Files in scripts/ can use test vars too
    else if (filePath.startsWith('scripts/')) {
      if (!envSchemaVars.has(varName) && !testEnvVars.has(varName)) {
        issues.push(`${filePath} uses process.env.${varName} but it's not in env schema or testEnvVars allowlist`);
      }
    }
  }
}

// Validate that files use astro:env imports instead of import.meta.env
// Two-tier approach: strict checks on critical files + comprehensive scan for all files
//
// NOTE: these checks skip astro-paper.config.ts: it uses process.env for build-time
// fallback logic that runs before Astro env is available.
// See the hardcoded fallback validation section below and CLAUDE.md for design rationale.

// Tier 1: Critical files must use astro:env imports (strict validation)
const criticalAstroEnvFiles = [
  'src/pages/robots.txt.ts',
  'src/layouts/Layout.astro',
  'src/components/CloudflareBeacon.astro',
  'src/config.ts'
];
for (const file of criticalAstroEnvFiles) {
  if (!existsSync(file)) continue;
  const content = readFileSync(file, 'utf-8');

  // Check for old pattern (import.meta.env.PUBLIC_*)
  const hasOldPattern = content.includes('import.meta.env.PUBLIC_');

  // Check for correct pattern (import from "astro:env/client")
  const hasCorrectImport = content.includes('from "astro:env/client"') || content.includes("from 'astro:env/client'");

  // Only flag if file uses PUBLIC_ vars but doesn't use astro:env
  if (hasOldPattern) {
    issues.push(`${file} uses import.meta.env.PUBLIC_* instead of astro:env/client`);
  } else if (!hasCorrectImport && /PUBLIC_\w+/.test(content)) {
    // File references PUBLIC_ vars but has no astro:env import
    issues.push(`${file} should import from "astro:env/client" for PUBLIC_ env vars`);
  }
}

// Tier 2: Comprehensive scan for any files using old pattern (catches stragglers)
const allSourceFiles = [
  ...findFiles('src/pages', ['ts', 'astro']),
  ...findFiles('src/layouts', ['ts', 'astro']),
  ...findFiles('src/components', ['ts', 'astro']),
  ...['src/config.ts', 'src/site-config.ts'].filter(file => existsSync(file))
];

for (const file of allSourceFiles) {
  // Skip files that tier 1 already checked
  if (criticalAstroEnvFiles.includes(file)) continue;

  const content = readFileSync(file, 'utf-8');

  // Flag any usage of import.meta.env.PUBLIC_* (should migrate to astro:env)
  if (content.includes('import.meta.env.PUBLIC_')) {
    issues.push(`${file} uses import.meta.env.PUBLIC_* instead of astro:env/client (new file not in critical list)`);
  }
}

// Validate hardcoded fallback URL in astro-paper.config.ts against registry
//
// Design decision: astro-paper.config.ts uses process.env with a hardcoded production URL fallback
// instead of astro:env because it runs at build initialization before Astro env is fully available.
// pr-visual-check.yml, unit-tests.yml, and production-deploy.yml set SITE_URL explicitly; linkwatch.yml and local
// dev build without it and use the fallback. We validate the literal against the registry to
// prevent drift. resolveSiteUrl() in scripts/lib/pdf-helpers.mjs holds a second copy of the
// literal, which this check does not cover.
if (!existsSync('astro-paper.config.ts')) {
  issues.push('astro-paper.config.ts not found - cannot validate its production URL fallback');
} else {
  const configContent = readFileSync('astro-paper.config.ts', 'utf-8');

  // Loose regex: tolerates variable renames, || vs ??, and single vs double quotes.
  // It matches only http:// or https:// URLs, to avoid false positives from other fallback expressions.
  const prodUrlMatch = configContent.match(/(?:\|\||\?\?)\s*["'](https?:\/\/[^"']+)["']/);
  if (prodUrlMatch === null) {
    issues.push('Failed to extract production URL fallback from astro-paper.config.ts - config format may have changed');
  } else {
    const hardcodedProdUrl = prodUrlMatch[1];
    const registryProdUrl = ConfigRegistry.environments['production-deploy'].SITE_URL.value;
    if (hardcodedProdUrl !== registryProdUrl) {
      issues.push(`astro-paper.config.ts production URL "${hardcodedProdUrl}" doesn't match registry "${registryProdUrl}"`);
    }
  }
}

// Validate local-develop.SITE_URL stays in sync with production-deploy.SITE_URL.
// Both represent the same production URL: production-deploy sets it explicitly, and
// local-develop reflects the code fallback. If production-deploy.SITE_URL changes, this
// catches the registry drift.
const prodDeploySiteUrl = ConfigRegistry.environments?.['production-deploy']?.SITE_URL?.value;
const localDevSiteUrl = ConfigRegistry.environments?.['local-develop']?.SITE_URL?.value;
if (prodDeploySiteUrl && localDevSiteUrl && prodDeploySiteUrl !== localDevSiteUrl) {
  issues.push(`Registry local-develop.SITE_URL "${localDevSiteUrl}" doesn't match production-deploy.SITE_URL "${prodDeploySiteUrl}" — update local-develop to reflect the effective fallback URL`);
}

// Validate astro.config.ts env schema BUILD_ENV default against registry.
// local-develop has no workflow, so this is its primary validator coverage:
// the schema default governs what BUILD_ENV resolves to in local dev.
if (astroConfigContent) {
  const schemaDefaultMatch = astroConfigContent.match(/BUILD_ENV:[\s\S]*?default:\s*["']([^"']+)["']/);
  if (schemaDefaultMatch === null) {
    issues.push('Failed to extract BUILD_ENV schema default from astro.config.ts - config format may have changed');
  } else {
    const schemaDefault = schemaDefaultMatch[1];
    const expectedDefault = BUILD_ENV_DEFAULT;
    if (schemaDefault !== expectedDefault) {
      issues.push(`astro.config.ts BUILD_ENV schema default "${schemaDefault}" should be "${expectedDefault}" (per registry local-develop)`);
    }
  }
}

// Validate buildFlags coverage: every flag must have an entry for every environment.
// A missing entry silently renders as '-' in the doc that config:generate writes, masking a registry gap.
const allEnvNames = Object.keys(ConfigRegistry.environments);
for (const [flagName, flagValues] of Object.entries(ConfigRegistry.buildFlags || {})) {
  for (const envName of allEnvNames) {
    if (!(envName in flagValues)) {
      issues.push(`Registry buildFlags.${flagName} is missing entry for environment "${envName}" (would render as '-' in docs)`);
    }
  }
}

// Validate that the environment doc on disk matches the generator's output.
// The shared generateDocContent() gives the validator and the generator identical logic.
const docsPath = 'docs/operations/environment-configuration.md';
if (!existsSync(docsPath)) {
  issues.push('The environment doc is missing. Run: npm run config:generate');
} else {
  const expectedDoc = generateDocContent(ConfigRegistry);
  // Normalize line endings before comparing to avoid CRLF/LF false positives
  const actualDoc = readFileSync(docsPath, 'utf-8').replace(/\r\n/g, '\n');
  const normalizedExpected = expectedDoc.replace(/\r\n/g, '\n');

  if (actualDoc !== normalizedExpected) {
    issues.push('The environment doc is out of date. Run: npm run config:generate');
  }
}

if (issues.length > 0) {
  console.error('❌ Validation failed:\n');
  issues.forEach(issue => console.error(`  - ${issue}`));
  process.exit(1);
}

console.log('✅ Configuration validation passed');
