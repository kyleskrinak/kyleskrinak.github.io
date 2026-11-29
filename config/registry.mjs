/**
 * Central Configuration Registry
 *
 * Single source of truth for all configuration values across environments.
 *
 * Scope: This registry covers deployment/environment configuration —
 * env vars, build flags, analytics gating, and deployment settings that
 * vary across environments. `astro-paper.config.ts` also holds static site
 * content (author, title, description, social links, etc.) that is intentionally
 * out of scope here — those values don't vary by environment and don't need
 * registry tracking.
 *
 * Naming conventions:
 * - environments: Uses Astro env var names (PUBLIC_*, BUILD_ENV, SITE_URL).
 *   These are the names set in workflow `env:` blocks and consumed by Astro.
 * - deployment.variables: Uses GitHub repository variable names (AWS_ACCOUNT_ID, etc.).
 *   These are referenced as `vars.VARIABLE_NAME` in workflow `with:` blocks,
 *   not in `env:` blocks — a different YAML namespace than environment vars.
 *   Secrets (source: 'secret') are referenced as `secrets.NAME` in workflows;
 *   their Astro-side name may differ (e.g., CLOUDFLARE_TOKEN_PROD secret →
 *   PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN env var).
 * - buildFlags: Astro framework flags set automatically at build time; these
 *   are NOT workflow env vars and cannot be overridden via `env:` blocks.
 *
 * Source field values (where configuration values come from):
 * - 'workflow': Set explicitly in workflow env blocks (required in CI)
 * - 'secret': Pulled from GitHub secrets (sensitive values, required in CI)
 * - 'github-var': GitHub repository variables (vars.VARIABLE_NAME in workflows)
 * - 'default': Defined by env schema default (astro.config.ts), always available
 * - 'optional': Can be set explicitly; when absent another var provides the value
 * - 'fallback': Not set as env var; effective value comes from code fallback logic
 * - 'omitted': Not set in this environment (value: null, not used)
 */

// NOTE: `location` fields specify files where config values are used.
// Line numbers are omitted because they drift after refactors and become
// misleading. The gating expression validation ensures correctness.

export const ConfigRegistry = {
  astro: {
    base: {
      value: '/',
      location: 'astro.config.ts',
      reason: 'Site deploys to the root of kyle.skrinak.com, never to a subpath',
      relatedDocs: 'docs/operations/deployment.md',
      impact: ['All URLs', 'Canonical paths', 'Asset paths']
    },
    trailingSlash: {
      value: 'always',
      location: 'astro.config.ts',
      reason: 'Consistency with Jekyll URL structure',
      relatedDocs: 'docs/operations/build-configuration.md',
      impact: [
        'Canonical URLs must end with /',
        'Redirects preserve trailing slash',
        'Link validation expects trailing /',
        'Test assertions use trailing /'
      ],
      relatedCode: ['src/utils/canonicalizePathname.ts', 'tests/test-utils.ts']
    }
  },

  environments: {
    'local-develop': {
      BUILD_ENV: { value: 'production', source: 'default', required: false },
      SITE_URL: {
        value: 'https://kyle.skrinak.com/',
        source: 'fallback',
        required: false,
        notes: 'Not set as env var; astro-paper.config.ts falls back to production URL. Set SITE_URL explicitly to override.'
      },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: {
        value: null,
        source: 'omitted',
        required: false,
        notes: 'Gated on import.meta.env.PROD — never loads in local dev builds.'
      },
      PUBLIC_GOOGLE_SITE_VERIFICATION: {
        value: null,
        source: 'omitted',
        required: false,
        notes: 'Not set here, so it never renders in local dev. Upstream src/config.ts has no import.meta.env.PROD gate.'
      }
    },
    'pr-visual-check': {
      // Builds with production settings to match committed baselines (generated locally without
      // analytics tokens). Analytics tokens are deliberately omitted: the scripts load async and
      // don't affect rendered visual output, and local baseline generation runs without them.
      BUILD_ENV: { value: 'production', source: 'workflow', required: true },
      SITE_URL: { value: 'https://kyle.skrinak.com/', source: 'workflow', required: true },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: { value: null, source: 'omitted', required: false },
      PUBLIC_GOOGLE_SITE_VERIFICATION: { value: null, source: 'omitted', required: false }
    },
    'unit-tests': {
      // Build check on every PR into develop and on pushes to develop and main, the way upstream
      // AstroPaper's ci.yml builds every PR. Production settings, no analytics tokens:
      // the build only has to succeed, and nothing deploys from it.
      BUILD_ENV: { value: 'production', source: 'workflow', required: true },
      SITE_URL: { value: 'https://kyle.skrinak.com/', source: 'workflow', required: true },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: { value: null, source: 'omitted', required: false },
      PUBLIC_GOOGLE_SITE_VERIFICATION: { value: null, source: 'omitted', required: false }
    },
    'main-aws': {
      BUILD_ENV: { value: 'production', source: 'workflow', required: true },
      SITE_URL: { value: 'https://kyle.skrinak.com/', source: 'workflow', required: true },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: { value: 'required', source: 'secret', required: true },
      PUBLIC_GOOGLE_SITE_VERIFICATION: { value: 'required', source: 'secret', required: true }
    }
  },

  // Astro framework flags set automatically at build time.
  // NOT workflow env vars — cannot be set or overridden via workflow `env:` blocks.
  buildFlags: {
    'import.meta.env.PROD': {
      'local-develop': false,    // astro dev: always false
      'pr-visual-check': true,     // astro build: always true
      'unit-tests': true,          // astro build: always true
      'main-aws': true             // astro build: always true
    }
  },

  analytics: {
    cloudflare: {
      gating: 'import.meta.env.PROD && PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN',
      location: 'src/components/CloudflareBeacon.astro',
      testPolicy: 'Skip on local URLs to avoid prod-build setup',
      testLocation: 'tests/test-utils.ts (isLocalUrl)'
    },
    googleSiteVerification: {
      // Upstream's method: no import.meta.env.PROD gate. The tag renders in any
      // build that sets the variable, and only main-aws sets it.
      gating: 'userConfig.site.googleVerification || PUBLIC_GOOGLE_SITE_VERIFICATION',
      location: 'src/config.ts',
      testPolicy: 'Not tested separately; only main-aws sets the variable',
      testLocation: null
    }
  },

  deployment: {
    'main-aws': {
      platform: 'AWS S3 + CloudFront',
      mechanism: 'OIDC authentication + AWS CLI',
      location: '.github/workflows/production-deploy.yml',
      variables: {
        AWS_ACCOUNT_ID: { value: 'required', source: 'github-var', location: '.github/workflows/production-deploy.yml' },
        AWS_DEPLOY_ROLE: { value: 'required', source: 'github-var', location: '.github/workflows/production-deploy.yml' },
        AWS_REGION: { value: 'required', source: 'github-var', location: '.github/workflows/production-deploy.yml' },
        AWS_S3_BUCKET: { value: 'required', source: 'github-var', location: '.github/workflows/production-deploy.yml' },
        AWS_CLOUDFRONT_DISTRIBUTION_ID: { value: 'required', source: 'github-var', location: '.github/workflows/production-deploy.yml' }
      },
      // Deliberately a sibling of `variables`, not a member of it: validate.mjs
      // cross-checks every key under `variables` against `vars.*` usage in the
      // workflow, and these are not workflow variables. The function is shipped
      // by hand from a developer machine, not by production-deploy.yml.
      edgeFunction: {
        name: 'Redirect_Trailing_Slash',
        distributionId: 'E1YF7GVLAW8XON',
        eventType: 'viewer-request',
        runtime: 'cloudfront-js-1.0',
        source: 'infra/cloudfront/redirect-trailing-slash.js',
        testCases: 'infra/cloudfront/test-cases.json',
        deployWith: 'infra/cloudfront/deploy.sh (add --publish to promote DEVELOPMENT to LIVE)',
        responsibilities: [
          '301 extensionless paths to the canonical trailing-slash form',
          'rewrite trailing-slash paths to index.html for the S3 origin',
          '301 legacy Jekyll and pre-rename URLs to their current locations'
        ],
        notes: 'Vendored into the repo so the function is not console-only. CloudFront allows one function per event type, so legacy redirects live inside this function rather than a second one. Published source is capped at 10 KB including comments; deploy.sh enforces that before staging. Runs ahead of the cache, so publishing takes effect with no invalidation.'
      },
      // Sibling of `variables` for the same reason as edgeFunction: managed by
      // hand from a developer machine, not by production-deploy.yml.
      accessLogging: {
        type: 'CloudFront standard logging (legacy, S3 delivery)',
        distributionId: 'E1YF7GVLAW8XON',
        bucket: 'kyle-skrinak-com-cf-logs',
        region: 'us-east-1',
        prefix: 'kyle.skrinak.com/',
        retentionDays: 30,
        manageWith: 'infra/cloudfront/enable-logging.sh (--apply to enable, --disable to turn off, --verify to check)',
        tests: 'tests/unit/cloudfront-enable-logging.test.mjs',
        notes: 'Temporary. Enabled 2026-10-12 to give a server-side record of Googlebot requests after Search Console failed validation of "Redirect error" for five legacy 301s (listed in the script header); turn off with --disable once the cause is found. Issue #376 is background on the earlier redirect work and does not track this logging. Dedicated bucket, never the site bucket: the deploy sync would delete or publish log files. Logs hold visitor IPs and user agents. Disable logging before deleting the bucket, or a third party could claim the bucket name and receive the logs.'
      }
    },
  },

  // Documentation only — not part of the astro.config.ts env schema, since
  // these vars are read by standalone Node scripts (scripts/migrate-notion-post.mjs,
  // scripts/notion-writeback.mjs), never by astro build/dev. config/validate.mjs
  // does still enforce their usage via the testEnvVars allowlist, and
  // notion-migrate.yml is intentionally excluded from WORKFLOW_TO_ENV_MAP
  // (it never runs `npm run build:ci`).
  externalServices: {
    notion: {
      mechanism: 'Notion → repo blog-post migration automation',
      location: '.github/workflows/notion-migrate.yml',
      variables: {
        NOTION_API_TOKEN: {
          value: 'required',
          source: 'secret',
          location: 'scripts/migrate-notion-post.mjs, scripts/notion-writeback.mjs',
          notes: 'Notion internal integration token. Scope the integration\'s connection to the Blog Backlog database only — not workspace-wide.'
        },
        NOTION_BLOG_BACKLOG_DATA_SOURCE_ID: {
          value: '89a69798-d03b-4ebb-8a7e-1259c0cc1c7a',
          source: 'github-var',
          location: 'scripts/migrate-notion-post.mjs',
          notes: 'Data source id for the Blog Backlog database (page id 4f820a24-1018-44f3-b9b8-6952e2f92d48).'
        }
      }
    }
  }
};
