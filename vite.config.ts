import { defineConfig } from 'vite-plus';

/** Vite+ for the whole repository. The protocol's own tests run in Bun (`bun test`), since it is what the example host runs in. */
export default defineConfig({
  // the code outside apps/ is laid out by hand
  fmt: { singleQuote: true, printWidth: 120, ignorePatterns: ['**', '!apps/**'] },
  lint: {
    ignorePatterns: ['**', '!apps/**'],
    plugins: ['typescript', 'unicorn', 'oxc'], options: { typeAware: true, typeCheck: false } },
});
