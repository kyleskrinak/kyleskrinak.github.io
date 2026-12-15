---
paths:
  - "src/content/pages/resume/index.md"
  - "src/lib/resume-*"
  - "scripts/**/*resume*"
  - "src/pages/resume.astro"
  - "src/pages/resume/**"
  - "src/content/pages/about.mdx"
  - "src/components/CurrentRole.astro"
---

# Resume Source

**Before editing `src/content/pages/resume/index.md`, any `src/lib/resume-*`, `scripts/*resume*`, `src/pages/resume*`, `src/content/pages/about.mdx`, or `src/components/CurrentRole.astro`, read `docs/features/resume-source.md`.** It records which frontmatter field populates which output. Do not infer that architecture from the code, and do not propose deleting a structured field as a duplicate of the body text — Kyle revises the resume quarterly, and those fields exist so one edit reaches every render.

Two facts that earlier sessions guessed wrong:
- `current_role` populates the resume's lead heading, both resume meta descriptions, and the About page sentence. The About page's own meta description (`description` in `about.mdx`) holds the one hand-typed copy of the title; change it when the title changes.
- No certifications on any resume, variants included (Manager Tools; see `docs/references/manager-tools-rubric.md`).
