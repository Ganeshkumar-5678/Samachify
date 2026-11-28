import appModule from '../server/dist/app.js';

// Resolve Express instance whether imported as ESM default or CommonJS exports.default
const app = appModule.default || appModule;

export default function handler(req, res) {
  return app(req, res);
}
