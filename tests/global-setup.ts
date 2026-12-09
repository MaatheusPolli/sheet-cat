import { execa } from 'execa';

/** Gera o dist/ uma vez para os testes que executam o binário real. */
export default async function setup(): Promise<void> {
  if (process.env.SKIP_BUILD) return;
  await execa('npx', ['tsup', '--silent'], { stdio: 'inherit' });
}
