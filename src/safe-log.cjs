'use strict';

function redactStream(secret, write) {
  if (!secret) return { push: write, finish: () => {} };
  let pending = '';
  return {
    push(chunk) {
      const data = pending + chunk;
      let position = 0;
      for (let match; (match = data.indexOf(secret, position)) !== -1;) {
        write(data.slice(position, match) + '[redacted]');
        position = match + secret.length;
      }
      const remainder = data.slice(position);
      let keep = Math.min(remainder.length, secret.length - 1);
      for (; keep > 0; keep--) {
        if (secret.startsWith(remainder.slice(-keep))) break;
      }
      const emit = remainder.slice(0, remainder.length - keep);
      pending = remainder.slice(remainder.length - keep);
      if (emit) write(emit);
    },
    finish() {
      if (pending) write(pending.length >= 8 ? '[redacted]' : pending);
      pending = '';
    }
  };
}

module.exports = { redactStream };
