-- Optional colour for a tech stack's logo: #rrggbb, or currentColor to follow
-- the client's text colour (keeps black brands visible in dark mode). Most brand icons
-- are single-colour SVGs drawn in currentColor, which renders black inside an
-- <img>; clients paint the logo in this colour instead (CSS mask). NULL shows
-- the logo as-is, which keeps multi-colour logos (e.g. Microsoft Word) intact.
ALTER TABLE tech_stacks ADD COLUMN logo_color TEXT;
