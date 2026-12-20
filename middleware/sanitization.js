function sanitizeKeys(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) {
    obj.forEach((item) => sanitizeKeys(item));
    return obj;
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || key.includes(".")) {
      delete obj[key];
    } else {
      sanitizeKeys(obj[key]);
    }
  }
  return obj;
}

function sanitizeRequest(req, res, next) {
  if (req.body) sanitizeKeys(req.body);
  if (req.params) sanitizeKeys(req.params);
  if (req.query) sanitizeKeys(req.query);
  next();
}

module.exports = { sanitizeKeys, sanitizeRequest };
