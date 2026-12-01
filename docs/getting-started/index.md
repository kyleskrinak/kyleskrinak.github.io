# Getting Started

Welcome to the Astro blog project! This section has everything you need to get the project running locally.

## Quick Start

### Prerequisites
- **Node.js**: 22.23.4 or later, per `engines` in `package.json`; CI runs Node 24 (check with `node --version`)
- **npm**: 12, the version `packageManager` in `package.json` names
- **Git**: For cloning and version control

### Setup (5 minutes)

```bash
# 1. Clone the repository
git clone https://github.com/kyleskrinak/kyleskrinak.github.io.git
cd kyleskrinak.github.io

# 2. Install dependencies without running package install scripts
npm ci --ignore-scripts

# 3. Install the git hooks (husky)
npm run prepare

# 4. Start the development server
npm run dev

# 5. Open in browser
# Visit http://localhost:4321
```

## What's Happening?

The dev server watches your files and automatically reloads the browser when you make changes. Perfect for development!

## Common Commands

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start development server (http://localhost:4321) |
| `npm run build` | Build for production (creates `dist/` folder) |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Check code for issues |
| `npm run format` | Auto-format code with Prettier |
| `npm run test:console` | Check for console errors |

## Project Structure

See [File Structure](./file-structure.md) for detailed explanation of the project layout.

## Technology Stack

See [Tech Stack](./tech-stack.md) for libraries and tools used.

## Writing Content

Ready to add new blog posts?

- **[Creating Posts Cheat Sheet](./creating-posts.md)** - Quick guide for writing new blog posts
  - File naming convention
  - Frontmatter template
  - Markdown examples
  - Publishing workflow

- **[Image Workflow Guide](./images.md)** - Complete guide for adding images
  - Source file management
  - Web optimization
  - Deployment locations
  - Accessibility requirements

## Next Steps

- **Want to understand the project better?** Read [File Structure](./file-structure.md)
- **Need to deploy?** See [Deployment Guide](../operations/deployment.md)
- **Have questions?** Check [Troubleshooting](../operations/troubleshooting.md)
- **Writing a post?** See [Creating Posts](./creating-posts.md)

---

**Stuck?** Most issues are common. Check the troubleshooting guide or review existing documentation.
