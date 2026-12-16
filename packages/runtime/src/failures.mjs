// Browser Driver adaptation of the Roots driver: generalized model, execution and viewer interfaces; later lifecycle and reporting changes. See THIRD_PARTY_NOTICES.md and licenses/Apache-2.0.txt at the package root.
const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const dispositions = new Set(["not_dispatched", "dispatched", "unknown"]);
const methods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
// Reviewed public text only: bounded, single-line, and without markup, URLs or
// query strings. This rejects common leaks; it cannot prove a label is safe.
const safeText = (value) =>
  typeof value === "string" &&
  value.trim() !== "" &&
  value.length <= 120 &&
  !/[\u0000-\u001f\u007f-\u009f<>]/.test(value) &&
  !/:\/\/|[?#]|^\s*\//.test(value);
const safeValue = (value) =>
  value === null ||
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value)) ||
  safeText(value);
const count = (value, max) =>
  Number.isSafeInteger(value) && value >= 0 && value <= max;

// Integration-authored first-failure details. Unknown fields and invalid
// details are dropped; `detailsOmitted` discloses that something was removed.
// An invalid check identifier keeps the failed step but drops every detail.
export function publicFailureRecord(value) {
  if (!object(value) || !identifier.test(value.check ?? ""))
    return { check: null, write: "unknown", detailsOmitted: true };
  const record = { check: value.check };
  let omitted = false;
  const take = (name, valid, normalize = (v) => v) => {
    if (value[name] === undefined) return;
    if (valid(value[name])) record[name] = normalize(value[name]);
    else omitted = true;
  };
  take("label", safeText);
  take("expected", safeValue);
  take("observed", safeValue);
  take(
    "locator",
    (v) => object(v) && count(v.matches, 10000),
    (v) => ({ matches: v.matches }),
  );
  take(
    "request",
    (v) =>
      object(v) &&
      methods.has(v.method) &&
      (v.route === undefined || safeText(v.route)) &&
      (v.status === undefined ||
        (Number.isSafeInteger(v.status) && v.status >= 100 && v.status <= 599)),
    (v) => ({
      method: v.method,
      ...(v.route !== undefined ? { route: v.route } : {}),
      ...(v.status !== undefined ? { status: v.status } : {}),
    }),
  );
  if (dispositions.has(value.write)) record.write = value.write;
  else {
    record.write = "unknown";
    omitted = true;
  }
  take("writes", (v) => count(v, 16));
  for (const key of Object.keys(value))
    if (
      ![
        "check",
        "label",
        "expected",
        "observed",
        "locator",
        "request",
        "write",
        "writes",
      ].includes(key)
    )
      omitted = true;
  if (
    (object(value.locator) && Object.keys(value.locator).length !== 1) ||
    (object(value.request) &&
      Object.keys(value.request).some(
        (key) => !["method", "route", "status"].includes(key),
      ))
  )
    omitted = true;
  if (omitted) record.detailsOmitted = true;
  return record;
}
