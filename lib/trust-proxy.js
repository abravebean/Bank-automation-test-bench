// Turns the TRUST_PROXY environment variable into Express's 'trust proxy' setting.
// Returns undefined when it isn't set, so the setting stays off.
//
// "true" is refused: it makes Express trust every X-Forwarded-For hop, so req.ip becomes
// the leftmost address, which the client writes itself. A client could then rotate that
// header and never reach the sign-in limit (R30). Use a hop count ("1") or the proxy's
// addresses ("loopback", "10.0.0.0/8") instead.
function trustProxySetting(value) {
  if (!value) return undefined;
  if (value === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts any X-Forwarded-For a client sends. Set the hop count instead ' +
        '(e.g. TRUST_PROXY=1 behind one load balancer) or the proxy addresses.'
    );
  }
  return /^\d+$/.test(value) ? Number(value) : value;
}

module.exports = { trustProxySetting };
