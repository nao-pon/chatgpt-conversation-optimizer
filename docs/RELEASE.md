# Release Checklist

Use this checklist whenever preparing a new release version.

## Version Bump

- Update `manifest.json` `version`.
- Update the README version badge to the same version:
  `https://img.shields.io/badge/version-X.Y.Z-blue`
- Confirm both files show the same version.

## Pre-Release Checks

- Review the recent commits and summarize user-facing changes.
- Run available validation checks before committing. At minimum:
  - `git diff --check`
  - `node --check <changed-js-file>` for each changed JavaScript file
  - Any project-specific tests or manual checks relevant to the release
- Confirm `git status --short` only contains intended release files.

## Release Commit

Use an English commit title and a GitHub Releases-ready body.

Recommended format:

```text
release: Version X.Y.Z

Short release summary written for users.

- Notable fix or improvement.
- Another user-facing change.
- Compatibility or export behavior update, if relevant.
```

## Release Packages

After committing the release version, build both ZIP packages:

```sh
pwsh -File .\scripts\package.ps1 -Target store -Clean
pwsh -File .\scripts\package.ps1 -Target release -Clean
```

Before finishing, verify the final commit with:

```sh
git log -1 --pretty=full
git status --short
```

## GitHub Release Notes

Follow the format of the [Version 2.3.1 release notes](https://github.com/nao-pon/chatgpt-conversation-optimizer/releases/tag/v2.3.1). Write in English and summarize user-facing changes since the previous published release tag.

- Use `Version X.Y.Z - Short description` as the GitHub release title and repeat it as the top-level heading in the body.
- Open with a short summary. Group changes under emoji-led section headings with concise bullet points.
- Include an **Upgrade notes** section that explains any required migration. For unpacked installations, remind users to reload the extension and refresh open ChatGPT tabs after updating.
- End with **Full Changelog** linked to the GitHub comparison from the previous release tag (`vA.B.C`) to the new tag (`vX.Y.Z`).

```markdown
# Version X.Y.Z - Short description

Briefly describe what this release improves for users.

## 🛠️ Topic for this release

- Describe a user-facing fix or improvement.

## 📦 Upgrade notes

Describe any migration requirements.

For an unpacked installation, reload the extension and refresh any open ChatGPT tabs after updating.

Full Changelog: [`vA.B.C...vX.Y.Z`](https://github.com/nao-pon/chatgpt-conversation-optimizer/compare/vA.B.C...vX.Y.Z)
```
