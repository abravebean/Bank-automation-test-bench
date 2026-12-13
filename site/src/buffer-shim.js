// Browser stand-in for the one Buffer call Ledgerline's engine makes (Buffer.from(hex, 'hex')).
// esbuild injects it into the playground bundle (--inject); the real server uses Node's Buffer.
export const Buffer = {
  from(text, encoding) {
    if (encoding !== 'hex') throw new Error(`buffer-shim: unsupported encoding ${encoding}`);
    const out = new Uint8Array(text.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(text.substr(i * 2, 2), 16);
    return out;
  },
};
