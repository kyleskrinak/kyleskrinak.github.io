# Documentation Index

Welcome! This directory contains all documentation for the Astro blog project. Use the links below to navigate to what you need.

## 🚀 Getting Started

**For new developers or contributors:**
- [Local Setup](./getting-started/) - Running the project locally
- [Creating Posts](./getting-started/creating-posts.md) - Quick guide for writing blog posts
- [Image Workflow](./getting-started/images.md) - Complete guide for adding images
- [Tech Stack](./getting-started/tech-stack.md) - Technology overview
- [File Structure](./getting-started/file-structure.md) - The project's layout

## 🔧 Operations

**For deployments and maintenance:**
- [Deployment Guide](./operations/deployment.md) - How to deploy to production
- [Maintenance](./operations/maintenance.md) - The maintenance schedule, the monitors, and what to do when something breaks
- [Troubleshooting](./operations/troubleshooting.md) - Common issues and fixes
- [All operations docs](./operations/) - GitFlow, build configuration, supply chain, and the rest

## ✨ Features

**Understanding project capabilities:**
- [Special Implementations](./features/special-implementations.md) - Custom features and why they exist
- [Resume Source and Data Flow](./features/resume-source.md) - Which resume frontmatter field populates which output
- [Resume Variants](./features/resume-variants.md) - Tailor a one-page resume PDF for a specific job role
- [Architecture Overview](./features/architecture.md) - How it all fits together

## 📚 Migration History

**Jekyll → Astro migration (January 2026):**
- See [CHANGELOG.md](../CHANGELOG.md) "Jekyll → Astro Migration" section for:
  - Performance improvements (Lighthouse scores, build time)
  - Technical decisions (presentations architecture, URL structure)
  - Breaking changes (none - full backward compatibility)
  - Migration process overview

## 🧪 Testing

**Quality assurance and validation:**
- [Link Checking](./link-checking.md) - Two-tier link validation (htmltest + Playwright)
- [Visual Regression Testing](./testing/visual-regression.md) - Screenshot-based testing approach
- [Console Error Testing](./testing/) - Checking for browser console issues

## 📊 Additional Resources

- **[README.md](../README.md)** - Main project README at root
- **[CHANGELOG.md](../CHANGELOG.md)** - Migration history; `git log --first-parent origin/main` lists each release since

---

## Quick Links by Role

### 👨‍💻 Developer
1. [Local Setup](./getting-started/)
2. [File Structure](./getting-started/file-structure.md)
3. [Special Features](./features/special-implementations.md)
4. [Resume Source and Data Flow](./features/resume-source.md)
5. [Resume Variants](./features/resume-variants.md)
6. [Testing](./testing/)

### 🚀 DevOps/Deployment
1. [Deployment Guide](./operations/deployment.md)
2. [Maintenance](./operations/maintenance.md)

### 📖 Understanding the Project
1. [Migration History](../CHANGELOG.md) - See "Jekyll → Astro Migration" section
2. [Special Features](./features/special-implementations.md)

### 🔍 Troubleshooting
1. [Troubleshooting Guide](./operations/troubleshooting.md)

---

## File Organization

```
docs/
├── index.md                           # You are here
│
├── getting-started/                   # For first-time users
│   ├── index.md
│   ├── creating-posts.md
│   ├── images.md
│   ├── tech-stack.md
│   └── file-structure.md
│
├── operations/                        # For deployment and maintenance
│   ├── index.md
│   ├── build-configuration.md
│   ├── dependency-pins.md
│   ├── deployment.md
│   ├── environment-configuration.md   # config:generate writes it from config/registry.mjs
│   ├── gitflow.md
│   ├── maintenance.md
│   ├── seo-thin-content-resolution.md
│   ├── supply-chain.md
│   └── troubleshooting.md
│
├── features/                          # Understanding capabilities
│   ├── index.md
│   ├── architecture.md
│   ├── resume-source.md
│   ├── resume-variants.md
│   └── special-implementations.md
│
├── references/                        # Reference material
│   └── manager-tools-rubric.md
│
├── testing/                           # QA and validation
│   ├── index.md
│   └── visual-regression.md
│
└── link-checking.md                   # Two-tier link validation
```
