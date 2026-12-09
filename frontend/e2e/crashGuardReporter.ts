/**
 * Notes when each test ran, so the crash guard's teardown can name the test
 * running when Python crashed (#684; crashGuard.ts). Prints nothing itself.
 */
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { noteTest } from "./crashGuard";

export default class CrashGuardReporter implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    const start = result.startTime.getTime();
    noteTest({ title: test.titlePath().filter(Boolean).join(" › "), start, end: start + result.duration });
  }

  printsToStdio(): boolean {
    return false;
  }
}
