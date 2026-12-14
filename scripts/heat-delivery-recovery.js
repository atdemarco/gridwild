const { setTimeout: sleep } = require("node:timers/promises");

function chain(error) {
  const result = [],
    seen = new Set();
  for (let item = error; item && result.length < 8 && !seen.has(item); item = item.cause) {
    seen.add(item);
    result.push(item);
  }
  return result;
}

function isTransientDeliveryError(error) {
  const errors = chain(error);
  // A wrapped fetch/EPROTO error must not hide a permanent cause.
  if (
    errors.some(
      (item) =>
        item.code === "ERR_ASSERTION" ||
        /CERT_|CERTIFICATE|SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER/i.test(
          item.code || ""
        ) ||
        /certificate (?:has expired|verify failed|verification failed|revoked)|self.signed certificate|alert unknown ca/i.test(
          item.message || ""
        ) ||
        /WRONG_VERSION_NUMBER|UNSUPPORTED_PROTOCOL|NO_CIPHERS_AVAILABLE|NO_PROTOCOLS_AVAILABLE|CA_MD_TOO_WEAK|DH_KEY_TOO_SMALL/i.test(
          item.code || ""
        ) ||
        /wrong version number|unsupported protocol|no ciphers available|no protocols available|unsafe legacy renegotiation disabled/i.test(
          item.message || ""
        ) ||
        [400, 401, 403, 404, 409, 412, 422].includes(item.$metadata?.httpStatusCode || item.actual)
    )
  )
    return false;
  return errors.some(
    (item) =>
      [408, 429, 500, 502, 503, 504].includes(item.$metadata?.httpStatusCode || item.actual) ||
      ["TimeoutError", "AbortError"].includes(item.name) ||
      (item.name === "TypeError" &&
        /fetch failed|failed to fetch|network|terminated/i.test(item.message || "")) ||
      [
        "ECONNRESET",
        "ECONNREFUSED",
        "ECONNABORTED",
        "ETIMEDOUT",
        "ENOTFOUND",
        "EAI_AGAIN",
        "EPIPE",
        "EPROTO",
        "EHOSTUNREACH",
        "ENETUNREACH",
        "ENETDOWN",
        "UND_ERR_SOCKET",
        "UND_ERR_CONNECT_TIMEOUT",
        "UND_ERR_HEADERS_TIMEOUT",
        "UND_ERR_BODY_TIMEOUT",
        "ERR_SSL_SSLV3_ALERT_BAD_RECORD_MAC",
        "ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC",
        "ERR_SSL_TLSV1_ALERT_DECRYPT_ERROR",
        "ERR_SSL_UNEXPECTED_EOF_WHILE_READING"
      ].includes(item.code) ||
      /^ERR_SSL_/.test(item.code || "") ||
      /ssl\/tls alert bad record mac|decryption failed or bad record mac|tlsv1 alert decrypt error/i.test(
        item.message || ""
      )
  );
}

function errorSummary(error) {
  return {
    name: error.name || "Error",
    code: chain(error).find((item) => item.code)?.code || null,
    message: String(error.message || error).slice(0, 400)
  };
}

// Transport outages wait indefinitely with a capped rate. Only work() is
// retried: state-write failures, explicit cancellation and permanent failures
// escape immediately. The caller retains its verified-file set across rounds.
async function recoverDelivery(
  work,
  {
    wait = (ms, signal) => sleep(ms, undefined, { signal }),
    onState = () => {},
    now = Date.now,
    signal
  } = {}
) {
  let failures = 0;
  for (;;) {
    signal?.throwIfAborted();
    await onState({ status: "active", failures });
    let result;
    try {
      result = await work();
    } catch (error) {
      signal?.throwIfAborted();
      if (!isTransientDeliveryError(error)) {
        await onState({ status: "action_required", failures, error: errorSummary(error) });
        throw error;
      }
      failures++;
      const delay = Math.min(300000, 15000 * 2 ** Math.min(failures - 1, 5));
      await onState({
        status: "waiting_to_retry",
        failures,
        delay_ms: delay,
        retry_at: new Date(now() + delay).toISOString(),
        error: errorSummary(error)
      });
      await wait(delay, signal);
      continue;
    }
    await onState({ status: "healthy", failures });
    return result;
  }
}

module.exports = { isTransientDeliveryError, recoverDelivery };
