---
name: authoring-skills
description: >
  EXPLICIT TRIGGER: read this skill before creating or editing a repository skill
  under `.omp/skills/`, including a new `SKILL.md`, its description triggers or
  supplementary files. It lists Grimoria's skill file conventions.
user-invocable: false
metadata:
  internal: true
---

# Grimoria skill conventions

PStack owns generic workflow and skill authoring. This skill records only
repository conventions:

- Put a skill at `.omp/skills/<name>/SKILL.md`. Frontmatter `name` must equal
  `<name>` and `description` must state what the skill covers and when to use it,
  with concrete trigger keywords.
- Make the trigger explicit: start `description` with what the task looks like
  (for example `EXPLICIT TRIGGER: read this skill before ...`) and name the
  artifacts or actions a user mentions.
- Keep only Grimoria-specific procedures and contracts here; do not duplicate
  PStack playbooks or generic coding guidance.
- Reference only real files and commands. Validate frontmatter, links, repo
  paths and commands with `node scripts/check-agent-docs.ts` (part of
  `npm run completion` and CI).
- Put large supplementary material inside the skill directory and link it from
  `SKILL.md`; merge overlapping documents instead of keeping parallel copies.
