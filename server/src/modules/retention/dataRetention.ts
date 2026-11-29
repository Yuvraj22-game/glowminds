import type { Logger } from "pino";
import type {
  ChatRepository,
  RetentionResult,
} from "../chat/prismaChatRepository";

const DAY_MS = 24 * 60 * 60 * 1000;

export class DataRetentionJob {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly repository: Pick<ChatRepository, "deleteExpiredData">,
    private readonly retentionDays: number,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  async runOnce(): Promise<RetentionResult> {
    const cutoff = new Date(this.now() - this.retentionDays * DAY_MS);
    return this.repository.deleteExpiredData(cutoff);
  }

  start() {
    if (this.timer) {
      return () => this.stop();
    }

    const runAndLog = () => {
      void this.runOnce()
        .then((deleted) => {
          this.logger.info({ deleted }, "Data retention cleanup completed");
        })
        .catch((error: unknown) => {
          this.logger.error({ err: error }, "Data retention cleanup failed");
        });
    };

    runAndLog();
    this.timer = setInterval(runAndLog, DAY_MS);
    this.timer.unref();
    return () => this.stop();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
