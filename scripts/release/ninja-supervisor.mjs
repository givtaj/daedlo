import { fork } from "node:child_process";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { ninjaDirectory, ninjaRead, ninjaWrite } from "./ninja-manager.mjs";
import { readLaunchFixture } from "./ninja-installation.mjs";

import {
  safeFrontend,
  safeObservation,
  safeStartup,
} from "./native-session.mjs";

/** A stable owner outside the selected runtime. The child drains on IPC disconnect. */
export async function createNinjaSupervisor({
  root,
  settings = {},
  frontend,
  fixtureConfig,
  timeoutMs = 30000,
}) {
  root = resolve(root);
  const marker = join(root, "child.json");
  let child = null,
    installation = null,
    sequence = 0,
    exited = null,
    accepted = false,
    launching = false,
    startup = { phase: "stopped", cleanup: "complete" },
    frontendStatus = frontend,
    completedAbandonment = null,
    childToken = null;
  const pending = new Map();
  async function orphan() {
    const r = await ninjaRead(marker, { optional: true });
    return !r || r.status === "closed" ? null : r;
  }
  async function request(action, payload = {}, onPhase) {
    if (!child || child.exitCode !== null || !child.connected)
      throw Object.assign(Error("Managed driver is unavailable."), {
        code: "child_unreachable",
      });
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        const e = Error(
          "Managed driver timed out; retained owned child requires cleanup.",
        );
        e.code = action === "status" ? "child_timeout" : "cleanup_incomplete";
        reject(e);
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer, onPhase });
      onPhase?.("queued");
      child.send({ id, action, ...payload }, (e) => {
        if (e) {
          clearTimeout(timer);
          pending.delete(id);
          reject(
            Object.assign(Error("Managed child communication failed."), {
              code: "child_unreachable",
            }),
          );
        }
      });
    });
  }
  async function idle() {
    const retained = await orphan();
    return {
      running: null,
      busy: retained ? null : false,
      paused: retained ? null : false,
      dirty: retained ? null : false,
      observation: safeObservation({
        status: retained ? "unreachable" : "not_running",
        ...(retained
          ? { error: { code: child ? "child_exited" : "child_unreachable" } }
          : {}),
      }),
      cleanupPending: !!retained,
      startup,
      frontend: frontendStatus,
    };
  }
  async function finishClose(reviewId) {
    let timer;
    const result = await Promise.race([
      exited,
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              Error("Managed child did not exit; cleanup handle retained."),
            ),
          timeoutMs,
        );
      }),
    ]).finally(() => clearTimeout(timer));
    const record = await ninjaRead(marker, { optional: true });
    if (
      record?.status !== "closed" ||
      record.token !== childToken ||
      record.installationId !== installation?.id ||
      (reviewId && record.recoveryId !== reviewId)
    ) {
      const e = Error(
        "Managed child exited without complete cleanup; retained recovery record.",
      );
      e.code = "cleanup_incomplete";
      throw e;
    }
    if (result.signal || result.code !== 0)
      throw Error(
        "Managed child was terminated; cleanup cannot be established.",
      );
    child = null;
    childToken = null;
    installation = null;
    accepted = false;
    exited = null;
    launching = false;
    startup = {
      ...startup,
      phase: startup.error ? "failed" : "stopped",
      cleanup: "complete",
    };
  }
  return {
    async checkLaunchInputs(receipt) {
      await readLaunchFixture(receipt, fixtureConfig);
    },
    async status({ onPhase } = {}) {
      if (launching)
        return {
          ready: false,
          running: null,
          busy: true,
          paused: false,
          dirty: null,
          observation: { status: "starting" },
          cleanupPending: true,
          startup,
          frontend: frontendStatus,
        };
      if (!child || child.exitCode !== null) return idle();
      try {
        const s = await request("status", { traceTiming: !!onPhase }, onPhase);
        return {
          ...s,
          observation: safeObservation(s.observation),
          startup,
          frontend: frontendStatus,
          running:
            s.ready || s.accepted
              ? {
                  id: installation.id,
                  version: installation.version,
                  sourceSha256: installation.sourceSha256,
                  viewerUrl: s.ready ? s.viewerUrl : null,
                }
              : null,
        };
      } catch (error) {
        return {
          running:
            accepted && installation
              ? {
                  id: installation.id,
                  version: installation.version,
                  sourceSha256: installation.sourceSha256,
                  viewerUrl: null,
                }
              : null,
          ready: false,
          busy: null,
          paused: null,
          dirty: null,
          observation: safeObservation({
            status: "unreachable",
            error: { code: error.code },
          }),
          cleanupPending: true,
          startup,
          frontend: frontendStatus,
        };
      }
    },
    async start(receipt) {
      if (child || (await orphan()))
        throw Error(
          "A managed driver still owns resources; finish cleanup first.",
        );
      await ninjaDirectory(root, { create: true });
      installation = receipt;
      completedAbandonment = null;
      accepted = false;
      frontendStatus = frontend;
      launching = true;
      startup = {
        phase: "bootstrap",
        cleanup: "pending",
        history: ["bootstrap"],
      };
      const token = randomUUID();
      childToken = token;
      const env = Object.fromEntries(
        [
          "PATH",
          "HOME",
          "TMPDIR",
          "TMP",
          "TEMP",
          "SystemRoot",
          "PLAYWRIGHT_BROWSERS_PATH",
        ]
          .filter((k) => process.env[k])
          .map((k) => [k, process.env[k]]),
      );
      if (receipt.playwrightBrowsersPath)
        env.PLAYWRIGHT_BROWSERS_PATH = receipt.playwrightBrowsersPath;
      child = fork(
        fileURLToPath(new URL("./ninja-child.mjs", import.meta.url)),
        [],
        {
          cwd: root,
          env,
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          serialization: "json",
          // Ctrl+C and a closed terminal signal the whole process group. Only
          // the runner may answer: it checks the draft and keeps the report.
          detached: process.platform !== "win32",
        },
      );
      exited = new Promise((resolve) =>
        child.once("exit", (code, signal) => {
          for (const p of pending.values()) {
            clearTimeout(p.timer);
            p.reject(
              Object.assign(
                Error("Managed driver exited before completing its request."),
                {
                  code: "child_exited",
                },
              ),
            );
          }
          pending.clear();
          resolve({ code, signal });
        }),
      );
      child.on("error", () => {});
      child.on("message", (m) => {
        if (m.event === "startup") {
          try {
            startup = safeStartup(m.startup);
            if (m.frontend) frontendStatus = safeFrontend(m.frontend);
          } catch {}
          return;
        }
        const p = pending.get(m.id);
        if (!p) return;
        if (m.event === "observing") {
          p.onPhase?.("observation");
          return;
        }
        pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.error) {
          const e = Error(m.error.message);
          e.code = m.error.code;
          p.reject(e);
        } else p.resolve(m.result);
      });
      await ninjaWrite(marker, {
        pid: child.pid,
        token,
        status: "starting",
        installationId: receipt.id,
      });
      try {
        await request("start", {
          installation: receipt,
          settings,
          frontend,
          fixtureConfig,
          marker,
          token,
        });
      } finally {
        launching = false;
      }
    },
    async cancelStartup() {
      if (launching) return request("cancelStartup");
      return { requested: false };
    },
    async quiesce() {
      if (child) await request("quiesce");
      else if (await orphan())
        throw Error("Previous managed driver cleanup is pending.");
    },
    async unquiesce() {
      if (child) await request("unquiesce");
    },
    async accept() {
      await request("accept");
      accepted = true;
    },
    async report() {
      return request("report");
    },
    async retryEvidence() {
      return request("retryEvidence");
    },
    async reviewAbandonment() {
      return request("reviewAbandonment");
    },
    async abandon({ reviewId } = {}) {
      if (typeof reviewId !== "string" || !/^[a-f0-9-]{36}$/.test(reviewId))
        throw Object.assign(Error("Select an exact recovery review."), {
          code: "stale_recovery_review",
        });
      if (!child && completedAbandonment?.reviewId === reviewId)
        return structuredClone(completedAbandonment);
      if (!child)
        throw Object.assign(Error("No owned child has this recovery review."), {
          code: "stale_recovery_review",
        });
      let result;
      if (child.exitCode === null && child.connected)
        result = await request("abandon", { reviewId });
      await finishClose(reviewId);
      completedAbandonment = result ?? {
        closed: true,
        abandoned: true,
        reviewId,
      };
      return structuredClone(completedAbandonment);
    },
    async close({ requireSafe = false } = {}) {
      if (!child) {
        if (await orphan())
          throw Error(
            "Previous managed driver cleanup is pending; retained child is not owned by this process.",
          );
        return;
      }
      let cleanup;
      if (child.exitCode === null && child.connected)
        cleanup = await request("close", { requireSafe });
      await finishClose();
      return cleanup;
    },
  };
}
