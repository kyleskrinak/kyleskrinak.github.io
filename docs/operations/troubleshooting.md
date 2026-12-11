# Troubleshooting Guide

## Quick Links

For specific troubleshooting scenarios, see:

### Build Issues
- [Deployment Guide - Troubleshooting](./deployment.md#troubleshooting) - Build failures, S3 upload issues, CloudFront problems

### Link Checking Issues
- [Link Checking Guide](../link-checking.md) - Two-tier link validation setup and common issues

### Visual Regression Issues
- [Visual Regression Guide](../testing/visual-regression.md#commands) - Baseline updates and the HTML report

### Configuration Issues
- [Build Configuration Guide](./build-configuration.md) - Pagefind setup, composite actions

## Common Issues

### Build Failures

**Symptom**: `npm run build` fails

**Solutions**:
1. Check for YAML parsing errors in front matter
2. Verify all images and assets are accessible
3. Check TypeScript errors: `npm run sync`
4. See [Deployment Guide troubleshooting section](./deployment.md#build-fails)

### Test Failures

**Symptom**: Tests fail locally or in CI

**Solutions**:
```bash
# Visual regression - regenerate baseline matching CI's Ubuntu font rendering (use before committing)
npm run test:visual:baseline:docker

# Link validation - confirm htmltest is on your PATH
htmltest --version

# Console errors - Playwright builds the site and starts its own preview server
npm run test:console
```

### Workflow Failures

**Symptom**: GitHub Actions workflow fails

**Solutions**:
1. Check workflow logs in Actions tab
2. If the deploy stopped at "Check Cloudflare production token presence," set the `CLOUDFLARE_TOKEN_PROD` repo secret ([Deployment Guide: GitHub Repository Configuration](./deployment.md#github-repository-configuration))
3. Check AWS credentials and permissions
4. See [Deployment Guide](./deployment.md#troubleshooting)
