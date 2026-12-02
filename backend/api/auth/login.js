// Explicit nested Vercel Function route; share the main router's auth and CORS handling.
module.exports = require('../[...path].js');
