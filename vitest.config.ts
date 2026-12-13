import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __DEV__: false },
  test: {
    exclude: ['**/node_modules/**', '**/.claude/worktrees/**']
  }
});
