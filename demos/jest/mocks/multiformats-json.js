module.exports = {
  encode: (o) => new TextEncoder().encode(JSON.stringify(o)),
  decode: (b) => JSON.parse(new TextDecoder().decode(b)),
};
