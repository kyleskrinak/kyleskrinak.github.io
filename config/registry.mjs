/**
 * Central Configuration Registry
 *
 * Single source of truth for all configuration values across environments.
 *
 * Scope: This registry covers deployment/environment configuration —
 * env vars, build flags, analytics gating, and deployment settings that
 * vary across environments. `astro-paper.config.ts` also holds static site
 * content (author, title, description, social links, etc.) that stays
 * out of scope here — those values don't vary by environment and don't need
 * registry tracking.
 *
 * Naming conventions:
 * - environments: keys are Astro env var names (PUBLIC_*, BUILD_ENV, SITE_URL).
 *   Workflow `env:` blocks set these names, and Astro reads them.
 * - deployment.variables: keys are GitHub repository variable names (AWS_ACCOUNT_ID, etc.).
 *   Workflows reference these as `vars.VARIABLE_NAME` in `with:` blocks,
 *   not in `env:` blocks — a different YAML namespace than environment vars.
 *   Workflows reference secrets (source: 'secret') as `secrets.NAME`;
 *   their Astro-side name may differ (e.g., CLOUDFLARE_TOKEN_PROD secret →
 *   PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN env var).
 * - buildFlags: framework flags that Astro sets at build time; these are NOT
 *   workflow env vars, and `env:` blocks can't override them.
 *
 * Source field values (where configuration values come from):
 * - 'workflow': the workflow's env block sets it (required in CI)
 * - 'secret': a GitHub secret supplies it (sensitive values, required in CI)
 * - 'github-var': GitHub repository variables (vars.VARIABLE_NAME in workflows)
 * - 'default': the env schema default (astro.config.ts) supplies it, always available
 * - 'optional': a workflow may set it; when absent, another var provides the value
 * - 'fallback': no env var sets it; code fallback logic supplies the effective value
 * - 'omitted': this environment doesn't set it (value: null, unused)
 */

// NOTE: `location` fields name the files that use each config value. They
// leave out line numbers, because line numbers drift after refactors and become
// misleading. For each analytics entry, validate.mjs confirms that the named
// file holds the gating expression.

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
        notes: 'No env var sets it; astro-paper.config.ts falls back to the production URL. Set SITE_URL to override it.'
      },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: {
        value: null,
        source: 'omitted',
        required: false,
        notes: 'import.meta.env.PROD gates it, so it never loads in local dev builds.'
      },
      PUBLIC_GOOGLE_SITE_VERIFICATION: {
        value: null,
        source: 'omitted',
        required: false,
        notes: 'This environment doesn\'t set it, so it never renders in local dev. Upstream src/config.ts has no import.meta.env.PROD gate.'
      }
    },
    'pr-visual-check': {
      // This workflow builds with production settings to match the baselines in the repo, which a local run
      // generates without analytics tokens. This workflow sets no analytics tokens: the scripts
      // load async and don't affect the rendered output, and local baseline generation runs
      // without them.
      BUILD_ENV: { value: 'production', source: 'workflow', required: true },
      SITE_URL: { value: 'https://kyle.skrinak.com/', source: 'workflow', required: true },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: { value: null, source: 'omitted', required: false },
      PUBLIC_GOOGLE_SITE_VERIFICATION: { value: null, source: 'omitted', required: false }
    },
    'unit-tests': {
      // Build check on every PR into develop and on pushes to develop, the way upstream
      // AstroPaper's ci.yml builds every PR. Production settings, no analytics tokens:
      // the build only has to succeed, and nothing deploys from it.
      BUILD_ENV: { value: 'production', source: 'workflow', required: true },
      SITE_URL: { value: 'https://kyle.skrinak.com/', source: 'workflow', required: true },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: { value: null, source: 'omitted', required: false },
      PUBLIC_GOOGLE_SITE_VERIFICATION: { value: null, source: 'omitted', required: false }
    },
    'production-deploy': {
      BUILD_ENV: { value: 'production', source: 'workflow', required: true },
      SITE_URL: { value: 'https://kyle.skrinak.com/', source: 'workflow', required: true },
      PUBLIC_CLOUDFLARE_ANALYTICS_TOKEN: { value: 'required', source: 'secret', required: true },
      PUBLIC_GOOGLE_SITE_VERIFICATION: { value: null, source: 'omitted', required: false }
    }
  },

  // Astro sets these framework flags at build time. They are NOT workflow env
  // vars: workflow `env:` blocks can't set or override them.
  buildFlags: {
    'import.meta.env.PROD': {
      'local-develop': false,        // astro dev: always false
      'pr-visual-check': true,       // astro build: always true
      'unit-tests': true,            // astro build: always true
      'production-deploy': true      // astro build: always true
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
      // build that sets the variable, and no workflow sets it: a DNS TXT record
      // verifies the domain in Google Search Console.
      gating: 'userConfig.site.googleVerification || PUBLIC_GOOGLE_SITE_VERIFICATION',
      location: 'src/config.ts',
      testPolicy: 'No separate test; no workflow sets the variable',
      testLocation: null
    }
  },

  deployment: {
    'production-deploy': {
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
      // A sibling of `variables`, not a member of it: validate.mjs
      // cross-checks every key under `variables` against `vars.*` usage in the
      // workflow, and these are not workflow variables. The function ships by
      // hand from a developer machine, not through production-deploy.yml.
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
        notes: 'The repo vendors the function, so it is not console-only. CloudFront allows one function per event type, so legacy redirects live inside this function rather than a second one. CloudFront caps published source at 10 KB, comments included; deploy.sh enforces that before staging. Runs ahead of the cache, so publishing takes effect with no invalidation.'
      },
      // Sibling of `variables` for the same reason as edgeFunction: its changes
      // go out by hand from a developer machine, not through production-deploy.yml.
      accessLogging: {
        type: 'CloudFront standard logging (legacy, S3 delivery)',
        distributionId: 'E1YF7GVLAW8XON',
        bucket: 'kyle-skrinak-com-cf-logs',
        region: 'us-east-1',
        prefix: 'kyle.skrinak.com/',
        retentionDays: 30,
        manageWith: 'infra/cloudfront/enable-logging.sh (--apply to enable, --disable to turn off, --verify to check)',
        tests: 'tests/unit/cloudfront-enable-logging.test.mjs',
        notes: 'Off. Logging ran from 2026-10-12 to give a server-side record of Googlebot requests after Search Console failed validation of "Redirect error" for five legacy 301s (the script header lists them). The log bucket stays; --apply turns logging back on, and --verify shows the current state. Issue #376 is background on the earlier redirect work and does not track this logging. Dedicated bucket, never the site bucket: the deploy sync would delete or publish log files. Logs hold visitor IPs and user agents. Before deleting the bucket, confirm with --verify that logging is off, or a third party could claim the bucket name and receive the logs.'
      }
    },
  },

  // Documentation only — not part of the astro.config.ts env schema, since
  // standalone Node scripts (scripts/migrate-notion-post.mjs,
  // scripts/notion-writeback.mjs) read these vars, never astro build/dev.
  // config/validate.mjs still enforces their usage via the testEnvVars
  // allowlist, and WORKFLOW_TO_ENV_MAP leaves out notion-migrate.yml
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
