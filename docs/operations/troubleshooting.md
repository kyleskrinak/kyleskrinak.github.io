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

### Docker Uses Too Much Disk Space

**Symptom**: Docker Desktop's `Docker.raw` takes up far more than about 10 GB, or the Mac runs low on space

Finder and `ls` show the file's maximum size, which it doesn't take up. Measure what it takes up, and what fills it:
```bash
du -h ~/Library/Containers/com.docker.docker/Data/vms/0/data/Docker.raw
docker system df
docker images
```

**What keeps it small**:
- **Build cache**: each rebuild in the pre-push hook (`docker-build-test.sh`) adds about 1.6 GB. `defaultKeepStorage` in `~/.docker/daemon.json` limits the cache to 5 GB. The repo doesn't track that file, so set the limit by hand on a new machine, then restart Docker Desktop:
  ```json
  { "builder": { "gc": { "enabled": true, "defaultKeepStorage": "5GB" } } }
  ```
  If the file already exists, add the `builder` key to it and keep its other settings.
- **Playwright images**: each version takes about 3.6 GB. After a passing run, `npm run test:visual:docker` and `npm run test:visual:baseline:docker` remove every Playwright image except the one they used.

**Solutions** (find the large row in `docker system df`):
1. **Build Cache** well over 5 GB: check the limit in `~/.docker/daemon.json`, and restart Docker Desktop. To clear the cache now, run the command below. It clears the cache for every project on the machine, and the next build runs slower.
   ```bash
   docker builder prune -a
   ```
2. **Images**: run `npm run test:visual:docker`, which removes the old Playwright images once it passes. To remove any other image, run `docker rmi <repository>:<tag>`.
3. **Containers or Local Volumes**: this repo keeps neither, so they belong to another project. Check what they hold before you remove them, because a volume can hold a database.
4. `docker system df` looks small but `du` doesn't: restart Docker Desktop, wait a few minutes, and measure again.

Don't delete `Docker.raw` by hand. That erases every image, container, and volume on the machine.

### Workflow Failures

**Symptom**: GitHub Actions workflow fails

**Solutions**:
1. Check workflow logs in Actions tab
2. If the deploy stopped at "Check Cloudflare production token presence," set the `CLOUDFLARE_TOKEN_PROD` repo secret ([Deployment Guide: GitHub Repository Configuration](./deployment.md#github-repository-configuration))
3. Check AWS credentials and permissions
4. See [Deployment Guide](./deployment.md#troubleshooting)
