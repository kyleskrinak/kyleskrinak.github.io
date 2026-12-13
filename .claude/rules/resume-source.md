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
- `current_role` populates the resume's lead heading, both meta descriptions, the About page sentence, the home page's author note, and the bio under each post. No file holds a hand-typed copy.
- No certifications on any resume, variants included (Manager Tools; see `docs/references/manager-tools-rubric.md`).
