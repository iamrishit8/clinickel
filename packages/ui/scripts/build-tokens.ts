import { writeFileSync } from 'node:fs';
import { themeCss } from '../src/css.ts';

writeFileSync(new URL('../src/styles/theme.generated.css', import.meta.url), themeCss());
