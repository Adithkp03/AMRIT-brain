# amrit-brain

Production-oriented TypeScript monorepo scaffold powered by pnpm workspaces.

## Workspace Layout

- `packages/shared` - shared utilities and types
- `packages/github-mcp` - GitHub MCP integration package
- `packages/vector-search` - vector search package
- `cli` - command-line entrypoint package
- `docs` - project documentation
- `.claude` - Claude-specific project notes/config placeholders

## Commands

- `pnpm build` - build all workspace packages
- `pnpm test` - run tests in all workspace packages
- `pnpm lint` - run lint/type-check checks
- `pnpm dev` - run package dev scripts in parallel
