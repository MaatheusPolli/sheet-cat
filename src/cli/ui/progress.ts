import type { Summary } from '../../reporters/summary';
import type { Colors } from './colors';
import { formatInt } from './format';

interface TtyStream {
  isTTY?: boolean;
  write(chunk: string): boolean;
}

/** Linha de progresso no stderr — só em TTY, para não sujar logs/pipes. */
export class Progress {
  private readonly enabled: boolean;
  private readonly started = Date.now();
  private active = false;

  constructor(
    private readonly stream: TtyStream,
    private readonly colors: Colors,
    enabled = true,
  ) {
    this.enabled = enabled && Boolean(stream.isTTY);
  }

  update(summary: Summary): void {
    if (!this.enabled) return;
    const seconds = Math.max((Date.now() - this.started) / 1000, 0.001);
    const rate = Math.round(summary.rows / seconds);
    const c = this.colors;
    this.stream.write(
      `\r\u001B[2K${c.cyan('›')} ${formatInt(summary.rows)} linhas · ${c.green(formatInt(summary.valid))} válidas · ` +
        `${c.red(formatInt(summary.rejected))} rejeitadas ${c.dim(`(${formatInt(rate)} linhas/s)`)}`,
    );
    this.active = true;
  }

  done(): void {
    if (this.active) this.stream.write('\r\u001B[2K');
    this.active = false;
  }
}
