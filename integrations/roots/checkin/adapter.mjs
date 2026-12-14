import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

// This adapter is for a single recording using a throwaway local customer.
// Raw request, response and customer identities never enter a public report.
export function createCheckinAdapter({
  page,
  owner,
  today,
  note,
  drop,
  injectedMissingNote,
  count,
}) {
  const endpoint = new URL("/api/checkins", page.url()).href;
  const panel = page.locator("[data-checkin-state]");
  const viewing = () =>
    page.locator('[data-checkin-state="Viewing"]').waitFor();
  let original, accepted;
  let attempted = false,
    confirmed = false;
  const isWrite = (req) => req.method() === "POST" && req.url() === endpoint;
  const markAttempt = (req) => {
    if (isWrite(req)) attempted = true;
  };
  page.on("request", markAttempt);
  const submitted = (req) => {
    const body = req.postDataJSON();
    assert.ok(
      body.request_id &&
        body.profile_id === owner &&
        body.date === today &&
        body.note === note &&
        body.feeling === "good" &&
        body.timezone === "Europe/Madrid",
      "Request matches the local synthetic draft",
    );
    original ??= body;
    assert.ok(
      isDeepStrictEqual(body, original),
      "Retry reuses the full original intent",
    );
  };
  const receipt = async (response) => {
    assert.equal(response.status(), 201);
    const row = await response.json();
    assert.ok(
      row.id &&
        row.date === today &&
        row.note === note &&
        row.feeling === "good" &&
        row.version === 0 &&
        row.timezone === "Europe/Madrid",
      "Server confirmed the requested values",
    );
    accepted ??= row;
    assert.ok(isDeepStrictEqual(row, accepted), "Same saved record on retry");
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const acknowledged = async (x, name) => {
    const [response] = await Promise.all([
      page.waitForResponse((r) => isWrite(r.request())),
      x.click(button(name)),
    ]);
    submitted(response.request());
    await receipt(response);
    await viewing();
  };
  return {
    model: { id: "roots.checkin", version: "1" },
    beginRun() {
      attempted = false;
      confirmed = false;
    },
    async observe() {
      const data = await panel.evaluate((el) => {
        const input = el.querySelector("#checkin-note");
        return {
          ...el.dataset,
          text: input?.value,
          feeling: el.querySelector('input[type="radio"]:checked')?.value,
          locked: input?.disabled === true,
          visibleNote: el.querySelector(".checkin-note")?.innerText,
        };
      });
      const owned = data.checkinProfile === owner && data.checkinDay === today;
      return {
        session: owned ? "synthetic-owner" : "other",
        connected: owned && page.isClosed() === false,
        facts: {
          phase: data.checkinState,
          intent_matches: data.feeling === "good" && data.text === note,
          operation_matches:
            !!original &&
            isDeepStrictEqual(
              JSON.parse(data.checkinOperationPayload || "null"),
              original,
            ),
          locked: data.locked,
          recorded:
            !!accepted &&
            isDeepStrictEqual(
              JSON.parse(data.checkinRecord || "null"),
              accepted,
            ) &&
            data.visibleNote === note,
        },
      };
    },
    handlers: {
      async save(_, x) {
        if (!drop) return acknowledged(x, "Save check-in");
        // Intercept the accepted response exactly once. Chromium sees a network error.
        let fault;
        const handler = async (route) => {
          try {
            submitted(route.request());
            await receipt(
              await route.fetch({ maxRetries: 0, maxRedirects: 0 }),
            );
          } catch (error) {
            fault = error;
          } finally {
            await route.abort("failed");
          }
        };
        await page.route(endpoint, handler, { times: 1 });
        try {
          await x.click(button("Save check-in"));
          await button("Retry same save").waitFor();
          if (fault) throw fault;
          assert.ok(accepted, "Fault happened after acknowledgement");
        } finally {
          await page.unroute(endpoint, handler);
        }
      },
      retry: (_, x) => acknowledged(x, "Retry same save"),
      reload: (_, x) =>
        x.effect(async () => {
          await page.reload();
          await viewing();
        }),
    },
    async evidence(id, _before, after) {
      if (!after.facts.recorded) return {};
      const response = await page.request.get(endpoint + "?date=" + today, {
        maxRedirects: 0,
      });
      assert.equal(response.status(), 200);
      const read = await response.json();
      assert.ok(
        read.profile_id === owner &&
          read.date === today &&
          isDeepStrictEqual(read.checkin, accepted),
        "Real independent read matches the original receipt",
      );
      // Negative control only: remove the note from a copy, never alter stored data.
      const compared =
        id === "reload" && injectedMissingNote
          ? { ...read.checkin, note: null }
          : read.checkin;
      const evidence = {
        matches: isDeepStrictEqual(compared, accepted),
        count: await count(),
      };
      confirmed = evidence.matches && evidence.count === 1;
      return evidence;
    },
    close() {
      page.off("request", markAttempt);
    },
    effectStatus: () => ({
      status: !attempted ? "not_attempted" : confirmed ? "saved" : "uncertain",
    }),
  };
}
