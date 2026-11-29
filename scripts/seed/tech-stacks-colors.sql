-- Default logo colours for the brand-icon tech stacks (needs migration 0039).
-- Brand colour for each single-colour icon; currentColor (follow the theme's
-- text colour) for black or very dark brands so they stay visible in dark
-- mode. Microsoft Excel/PowerPoint/Word keep their own colours (left NULL).
-- Only fills rows that have no colour yet, so it never overwrites a colour
-- picked in the admin, and re-running changes nothing.

UPDATE tech_stacks SET logo_color = '#7952b3', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Bootstrap') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#fbf0df', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Bun') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#00599c', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('C++') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#512bd4', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('C#') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#663399', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('CSS') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Deno') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#2496ed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Docker') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#512bd4', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('.NET') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#c5f74f', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Drizzle ORM') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#b4ca65', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('EJS') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Express.js') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#f05032', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Git') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#2088ff', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('GitHub Actions') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#0ae448', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('GSAP') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#f0772b', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Handlebars.js') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#e34f26', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('HTML') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#f7df1e', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('JavaScript') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#0769ad', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('jQuery') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#ff2d20', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Laravel') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#fcc624', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Linux') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Markdown') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#4479a1', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('MySQL') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#00c7b7', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Netlify') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Next.js') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#009639', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Nginx') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#5fa04e', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Node.js') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#cb3837', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('npm') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#00dc82', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Nuxt') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#777bb4', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('PHP') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('PM2') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#dd3a0a', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('PostCSS') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#4169e1', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('PostgreSQL') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#3776ab', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Python') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#61dafb', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('React') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#ff4438', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Redis') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#cc6699', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Sass') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('shadcn/ui') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#0f80cc', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('SQLite') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#3fcf8e', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Supabase') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#06b6d4', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Tailwind CSS') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#ff4154', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('TanStack') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Three.js') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#3178c6', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('TypeScript') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#e95420', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Ubuntu') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Vercel') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#f16728', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Vitess') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#4fc08d', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Vue.js') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#f24e1e', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Figma') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#3884ff', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('GitBook') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('GitHub') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#fc6d26', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('GitLab') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Railway') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#d97757', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Claude') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#f38020', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Cloudflare') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#57a143', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Neovim') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = 'currentColor', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('GitHub Copilot') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#fa520f', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Mistral AI') AND logo_color IS NULL;
UPDATE tech_stacks SET logo_color = '#01a4ff', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lower(name) = lower('Warp') AND logo_color IS NULL;
